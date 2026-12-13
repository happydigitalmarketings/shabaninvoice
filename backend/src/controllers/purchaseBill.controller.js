const path = require('path');
const PurchaseBill = require('../models/PurchaseBill');
const { uploadPdfBuffer, deletePdfFromGridFs } = require('../utils/gridfs');

const computePaymentFields = ({ grandTotal, paymentStatus, amountPaid }) => {
  const total = Math.max(0, Number(grandTotal) || 0);
  if (paymentStatus === 'paid') {
    return { grandTotal: total, amountPaid: total, balanceDue: 0, paymentStatus: 'paid' };
  }
  if (paymentStatus === 'unpaid' && (amountPaid === undefined || Number(amountPaid) === 0)) {
    return { grandTotal: total, amountPaid: 0, balanceDue: total, paymentStatus: 'unpaid' };
  }
  const paid = Math.min(total, Math.max(0, Number(amountPaid) || 0));
  const balance = Math.max(0, total - paid);
  const status = total > 0 && paid >= total ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
  return { grandTotal: total, amountPaid: paid, balanceDue: balance, paymentStatus: status };
};

// GET /api/purchase-bills
const getAll = async (req, res) => {
  try {
    const { search, paymentStatus, category, from, to } = req.query;
    const query = {};

    if (paymentStatus && paymentStatus !== 'all') {
      query.paymentStatus = paymentStatus;
    }
    if (category && category !== 'all') {
      query.category = category;
    }
    if (from || to) {
      query.billDate = {};
      if (from) query.billDate.$gte = from;
      if (to) query.billDate.$lte = to;
    }
    if (search) {
      const regex = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      query.$or = [
        { billNumber: regex },
        { vendorName: regex },
        { vendorGstin: regex },
        { category: regex },
      ];
    }

    const purchaseBills = await PurchaseBill.find(query).sort({ billDate: -1, createdAt: -1 });
    const summary = purchaseBills.reduce(
      (acc, bill) => {
        acc.totalAmount += Number(bill.grandTotal) || 0;
        acc.totalPaid += Number(bill.amountPaid) || 0;
        acc.totalBalance += Number(bill.balanceDue) || 0;
        acc.totalGst += Number(bill.gstAmount) || 0;
        return acc;
      },
      { totalAmount: 0, totalPaid: 0, totalBalance: 0, totalGst: 0 }
    );

    res.json({ purchaseBills, total: purchaseBills.length, summary });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// POST /api/purchase-bills
const create = async (req, res) => {
  try {
    const {
      billNumber,
      billDate,
      vendorName,
      vendorGstin,
      vendorPhone,
      category,
      taxableAmount,
      gstAmount,
      grandTotal,
      paymentStatus,
      amountPaid,
      notes,
    } = req.body;

    if (!billNumber?.trim()) return res.status(400).json({ message: 'Bill number is required' });
    if (!billDate) return res.status(400).json({ message: 'Bill date is required' });
    if (!vendorName?.trim()) return res.status(400).json({ message: 'Vendor name is required' });

    const paymentFields = computePaymentFields({ grandTotal, paymentStatus, amountPaid });

    let pdfAttachment;
    if (req.file?.buffer) {
      const ext = path.extname(req.file.originalname || '').toLowerCase() || '.pdf';
      const storedFilename = `purchase-bill-${Date.now()}${ext}`;
      const uploaded = await uploadPdfBuffer({
        buffer: req.file.buffer,
        filename: storedFilename,
        metadata: { billNumber: billNumber.trim(), vendorName: vendorName.trim() },
      });
      pdfAttachment = {
        originalName: req.file.originalname || storedFilename,
        filename: storedFilename,
        url: `/uploads/purchase-bills/${storedFilename}`,
        gridFsId: uploaded.gridFsId,
        size: req.file.size,
        uploadedAt: new Date(),
      };
    }

    const bill = await PurchaseBill.create({
      billNumber: billNumber.trim(),
      billDate,
      vendorName: vendorName.trim(),
      vendorGstin: vendorGstin?.trim() || '',
      vendorPhone: vendorPhone?.trim() || '',
      category: category?.trim() || 'Raw Materials',
      taxableAmount: Math.max(0, Number(taxableAmount) || 0),
      gstAmount: Math.max(0, Number(gstAmount) || 0),
      ...paymentFields,
      notes: notes?.trim() || '',
      ...(pdfAttachment ? { pdfAttachment } : {}),
    });

    res.status(201).json(bill);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

// PUT /api/purchase-bills/:id
const update = async (req, res) => {
  try {
    const existing = await PurchaseBill.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'Purchase bill not found' });

    const paymentFields = computePaymentFields({
      grandTotal: req.body.grandTotal !== undefined ? req.body.grandTotal : existing.grandTotal,
      paymentStatus: req.body.paymentStatus !== undefined ? req.body.paymentStatus : existing.paymentStatus,
      amountPaid: req.body.amountPaid !== undefined ? req.body.amountPaid : existing.amountPaid,
    });

    const updates = {
      ...(req.body.billNumber !== undefined ? { billNumber: String(req.body.billNumber).trim() } : {}),
      ...(req.body.billDate !== undefined ? { billDate: req.body.billDate } : {}),
      ...(req.body.vendorName !== undefined ? { vendorName: String(req.body.vendorName).trim() } : {}),
      ...(req.body.vendorGstin !== undefined ? { vendorGstin: String(req.body.vendorGstin).trim() } : {}),
      ...(req.body.vendorPhone !== undefined ? { vendorPhone: String(req.body.vendorPhone).trim() } : {}),
      ...(req.body.category !== undefined ? { category: String(req.body.category).trim() } : {}),
      ...(req.body.taxableAmount !== undefined ? { taxableAmount: Math.max(0, Number(req.body.taxableAmount) || 0) } : {}),
      ...(req.body.gstAmount !== undefined ? { gstAmount: Math.max(0, Number(req.body.gstAmount) || 0) } : {}),
      ...(req.body.notes !== undefined ? { notes: String(req.body.notes).trim() } : {}),
      ...paymentFields,
    };

    const updated = await PurchaseBill.findByIdAndUpdate(req.params.id, updates, {
      new: true,
      runValidators: true,
    });
    res.json(updated);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

// PATCH /api/purchase-bills/:id/payment-status
const setPaymentStatus = async (req, res) => {
  try {
    const bill = await PurchaseBill.findById(req.params.id);
    if (!bill) return res.status(404).json({ message: 'Purchase bill not found' });

    const nextStatus = req.body.paymentStatus;
    if (nextStatus !== 'paid' && nextStatus !== 'unpaid') {
      return res.status(400).json({ message: 'paymentStatus must be paid or unpaid' });
    }

    const paymentFields = computePaymentFields({
      grandTotal: bill.grandTotal,
      paymentStatus: nextStatus,
      amountPaid: nextStatus === 'paid' ? bill.grandTotal : 0,
    });

    Object.assign(bill, paymentFields);
    await bill.save();
    res.json(bill);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

// POST /api/purchase-bills/:id/upload-pdf
const uploadPdf = async (req, res) => {
  try {
    const bill = await PurchaseBill.findById(req.params.id);
    if (!bill) return res.status(404).json({ message: 'Purchase bill not found' });
    if (!req.file?.buffer) return res.status(400).json({ message: 'PDF file is required' });

    if (bill.pdfAttachment) {
      await deletePdfFromGridFs({
        gridFsId: bill.pdfAttachment.gridFsId,
        filename: bill.pdfAttachment.filename,
      });
    }

    const ext = path.extname(req.file.originalname || '').toLowerCase() || '.pdf';
    const storedFilename = `purchase-bill-${Date.now()}${ext}`;
    const uploaded = await uploadPdfBuffer({
      buffer: req.file.buffer,
      filename: storedFilename,
      metadata: { billId: String(bill._id), billNumber: bill.billNumber },
    });

    bill.pdfAttachment = {
      originalName: req.file.originalname || storedFilename,
      filename: storedFilename,
      url: `/uploads/purchase-bills/${storedFilename}`,
      gridFsId: uploaded.gridFsId,
      size: req.file.size,
      uploadedAt: new Date(),
    };

    await bill.save();
    res.json(bill);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

// DELETE /api/purchase-bills/:id
const remove = async (req, res) => {
  try {
    const bill = await PurchaseBill.findByIdAndDelete(req.params.id);
    if (!bill) return res.status(404).json({ message: 'Purchase bill not found' });

    if (bill.pdfAttachment) {
      await deletePdfFromGridFs({
        gridFsId: bill.pdfAttachment.gridFsId,
        filename: bill.pdfAttachment.filename,
      });
    }
    res.json({ message: 'Purchase bill deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

module.exports = { getAll, create, update, setPaymentStatus, uploadPdf, remove };
