const Enquiry = require('../models/Enquiry');
const { ENQUIRY_STATUSES } = require('../models/Enquiry');

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const normalizePhone = (phone) => String(phone || '').replace(/\D+/g, '');

const cleanPhoneValue = (phone) => String(phone || '').replace(/^p:\s*/i, '').trim();

const normalizeStatus = (value) => {
  const cleaned = String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if (cleaned === 'contacted' || cleaned === 'followup') return 'follow_up';
  if (cleaned === 'closed' || cleaned === 'notinterested') return 'not_interested';
  return ENQUIRY_STATUSES.includes(cleaned) ? cleaned : 'new';
};

const toYmdDate = (value) => {
  if (!value) return '';
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return '';
    // Format in IST (+05:30) fallback when falling back to MongoDB createdAt UTC Date
    const ist = new Date(value.getTime() + 5.5 * 60 * 60 * 1000);
    return ist.toISOString().slice(0, 10);
  }
  const s = String(value).trim();
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(2, '0')}`;
  }
  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    return `${dmyMatch[3]}-${dmyMatch[2].padStart(2, '0')}-${dmyMatch[1].padStart(2, '0')}`;
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) {
    const ist = new Date(parsed.getTime() + 5.5 * 60 * 60 * 1000);
    return ist.toISOString().slice(0, 10);
  }
  return '';
};

// GET /api/enquiries
const getAll = async (req, res) => {
  try {
    const { search, city, status, from, to } = req.query;
    const fromDate = from ? toYmdDate(from) : '';
    const toDate = to ? toYmdDate(to) : '';
    const query = {};

    if (status && status !== 'all') {
      const normalized = normalizeStatus(status);
      if (normalized === 'follow_up') {
        query.status = { $in: ['follow_up', 'contacted'] };
      } else if (normalized === 'not_interested') {
        query.status = { $in: ['not_interested', 'closed'] };
      } else if (ENQUIRY_STATUSES.includes(normalized)) {
        query.status = normalized;
      }
    }

    if (city && city !== 'all') {
      query.city = new RegExp(`^${escapeRegex(String(city).trim())}$`, 'i');
    }

    if (search) {
      const regex = new RegExp(escapeRegex(String(search).trim()), 'i');
      query.$or = [
        { name: regex },
        { phone: regex },
        { city: regex },
        { product: regex },
        { notes: regex },
      ];
    }

    const [rawEnquiries, allCities, counts] = await Promise.all([
      Enquiry.find(query).sort({ enquiryDate: -1, createdAt: -1 }),
      Enquiry.distinct('city', { city: { $nin: ['', null] } }),
      Enquiry.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);

    const enquiries = (fromDate || toDate)
      ? rawEnquiries.filter((item) => {
          const itemDate = toYmdDate(item.enquiryDate || item.createdAt);
          if (!itemDate) return false;
          if (fromDate && itemDate < fromDate) return false;
          if (toDate && itemDate > toDate) return false;
          return true;
        })
      : rawEnquiries;

    const summary = {
      total: 0,
      new: 0,
      contacted: 0,
      converted: 0,
      closed: 0,
    };

    for (const row of counts) {
      if (row._id && Object.prototype.hasOwnProperty.call(summary, row._id)) {
        summary[row._id] = row.count;
      }
      summary.total += row.count;
    }

    const cities = allCities
      .map((c) => String(c || '').trim())
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b));

    res.json({ enquiries, total: enquiries.length, cities, summary });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// POST /api/enquiries
const create = async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const phone = cleanPhoneValue(req.body.phone);
    const city = String(req.body.city || '').trim();
    const enquiryDate = String(req.body.enquiryDate || '').trim();

    if (!name) return res.status(400).json({ message: 'Name is required' });
    if (!phone) return res.status(400).json({ message: 'Phone number is required' });

    const enquiry = await Enquiry.create({
      name,
      phone,
      city,
      product: String(req.body.product || '').trim(),
      notes: String(req.body.notes || '').trim(),
      source: String(req.body.source || 'Manual').trim() || 'Manual',
      status: normalizeStatus(req.body.status),
      enquiryDate,
    });

    res.status(201).json(enquiry);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

// POST /api/enquiries/import
const bulkImport = async (req, res) => {
  try {
    const rows = Array.isArray(req.body.rows) ? req.body.rows : null;
    const skipDuplicates = req.body.skipDuplicates !== false;
    const batchName = String(req.body.fileName || `csv-${Date.now()}`).trim();

    if (!rows || rows.length === 0) {
      return res.status(400).json({ message: 'No rows provided for import' });
    }

    if (rows.length > 5000) {
      return res.status(400).json({ message: 'Maximum 5,000 rows per import' });
    }

    const existingPhones = new Set();
    if (skipDuplicates) {
      const existing = await Enquiry.find({}, { phone: 1 }).lean();
      for (const item of existing) {
        const key = normalizePhone(item.phone) || String(item.phone || '').trim().toLowerCase();
        if (key) existingPhones.add(key);
      }
    }

    const docs = [];
    let skippedInvalid = 0;
    let skippedDuplicate = 0;

    for (const row of rows) {
      const name = String(row?.name || '').trim();
      const phone = cleanPhoneValue(row?.phone);
      const city = String(row?.city || '').trim();
      const enquiryDate = String(row?.enquiryDate || '').trim();

      if (!name || !phone) {
        skippedInvalid += 1;
        continue;
      }

      const phoneKey = normalizePhone(phone) || phone.toLowerCase();
      if (skipDuplicates && existingPhones.has(phoneKey)) {
        skippedDuplicate += 1;
        continue;
      }
      if (skipDuplicates) {
        existingPhones.add(phoneKey);
      }

      docs.push({
        name,
        phone,
        city,
        product: String(row?.product || '').trim(),
        notes: String(row?.notes || '').trim(),
        source: String(row?.source || 'CSV Import').trim() || 'CSV Import',
        status: normalizeStatus(row?.status),
        enquiryDate,
        importBatch: batchName,
      });
    }

    const inserted = docs.length > 0 ? await Enquiry.insertMany(docs, { ordered: false }) : [];

    res.status(201).json({
      imported: inserted.length,
      skippedDuplicate,
      skippedInvalid,
      totalReceived: rows.length,
    });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

// PUT /api/enquiries/:id
const update = async (req, res) => {
  try {
    const payload = {};
    if (req.body.name !== undefined) {
      const name = String(req.body.name || '').trim();
      if (!name) return res.status(400).json({ message: 'Name is required' });
      payload.name = name;
    }
    if (req.body.phone !== undefined) {
      const phone = cleanPhoneValue(req.body.phone);
      if (!phone) return res.status(400).json({ message: 'Phone number is required' });
      payload.phone = phone;
    }
    if (req.body.city !== undefined) payload.city = String(req.body.city || '').trim();
    if (req.body.enquiryDate !== undefined) payload.enquiryDate = String(req.body.enquiryDate || '').trim();
    if (req.body.product !== undefined) payload.product = String(req.body.product || '').trim();
    if (req.body.notes !== undefined) payload.notes = String(req.body.notes || '').trim();
    if (req.body.source !== undefined) payload.source = String(req.body.source || '').trim();
    if (req.body.status !== undefined) payload.status = normalizeStatus(req.body.status);

    const enquiry = await Enquiry.findByIdAndUpdate(req.params.id, payload, {
      new: true,
      runValidators: true,
    });
    if (!enquiry) return res.status(404).json({ message: 'Enquiry not found' });
    res.json(enquiry);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

// PATCH /api/enquiries/:id/status
const updateStatus = async (req, res) => {
  try {
    const raw = String(req.body.status || '').trim();
    if (!raw) {
      return res.status(400).json({ message: 'Invalid status' });
    }
    const status = normalizeStatus(raw);
    const enquiry = await Enquiry.findByIdAndUpdate(
      req.params.id,
      { status },
      { new: true, runValidators: true }
    );
    if (!enquiry) return res.status(404).json({ message: 'Enquiry not found' });
    res.json(enquiry);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

// DELETE /api/enquiries/:id
const remove = async (req, res) => {
  try {
    const enquiry = await Enquiry.findByIdAndDelete(req.params.id);
    if (!enquiry) return res.status(404).json({ message: 'Enquiry not found' });
    res.json({ message: 'Enquiry deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// DELETE /api/enquiries
const removeAll = async (_req, res) => {
  try {
    const result = await Enquiry.deleteMany({});
    res.json({ message: 'All enquiries deleted', deletedCount: result.deletedCount || 0 });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

module.exports = { getAll, create, bulkImport, update, updateStatus, remove, removeAll };
