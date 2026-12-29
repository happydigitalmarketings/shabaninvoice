import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Trash2,
  Upload,
  Download,
  Phone,
  MapPin,
  Calendar,
  MessageSquareText,
  X,
} from 'lucide-react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { enquiriesApi } from '../api/enquiries.api';
import {
  ENQUIRY_STATUSES,
  type Enquiry,
  type EnquiryImportResult,
  type EnquiryImportRow,
  type EnquiryStatus,
} from '../types/enquiry.types';
import {
  cleanCsvPhone,
  detectCsvColumn,
  downloadCsvFile,
  parseCsvText,
  readCsvFileText,
} from '../utils/csv.utils';
import { safeFormatDate } from '../utils/date.utils';

type DisplayStatus = (typeof ENQUIRY_STATUSES)[number];

interface EnquiryFormState {
  name: string;
  phone: string;
  city: string;
  enquiryDate: string;
  status: DisplayStatus;
  notes: string;
}

interface CsvImportState {
  fileName: string;
  rawText: string;
  delimiter: string;
  headers: string[];
  rawRows: Record<string, string>[];
  nameCol: string;
  phoneCol: string;
  cityCol: string;
  dateCol: string;
  skipDuplicates: boolean;
}

const normalizeDisplayStatus = (status?: EnquiryStatus): DisplayStatus => {
  if (status === 'contacted') return 'follow_up';
  if (status === 'closed') return 'not_interested';
  if (
    status === 'new' ||
    status === 'follow_up' ||
    status === 'converted' ||
    status === 'not_interested'
  ) {
    return status;
  }
  return 'new';
};

const STATUS_META: Record<
  DisplayStatus,
  { label: string; bg: string; color: string; border: string }
> = {
  new: {
    label: 'New',
    bg: 'var(--badge-issued-bg)',
    color: 'var(--badge-issued-text)',
    border: 'var(--badge-issued-border)',
  },
  converted: {
    label: 'Converted',
    bg: 'var(--badge-paid-bg)',
    color: 'var(--badge-paid-text)',
    border: 'var(--badge-paid-border)',
  },
  follow_up: {
    label: 'Follow-up',
    bg: 'var(--badge-partial-bg)',
    color: 'var(--badge-partial-text)',
    border: 'var(--badge-partial-border)',
  },
  not_interested: {
    label: 'Not Interested',
    bg: 'var(--badge-unpaid-bg)',
    color: 'var(--badge-unpaid-text)',
    border: 'var(--badge-unpaid-border)',
  },
};

const emptyForm = (): EnquiryFormState => ({
  name: '',
  phone: '',
  city: '',
  enquiryDate: format(new Date(), 'yyyy-MM-dd'),
  status: 'new',
  notes: '',
});

const NAME_ALIASES = [
  'first name',
  'full name',
  'customer name',
  'contact name',
  'person name',
  'buyer name',
  'lead name',
  'name',
  'first',
  'customer',
  'buyer',
];

const NAME_EXCLUDED_HEADERS = [
  'ad name',
  'adset name',
  'ad set name',
  'campaign name',
  'form name',
  'page name',
  'platform name',
];

const PHONE_ALIASES = [
  'phone number',
  'mobile number',
  'contact number',
  'whatsapp number',
  'whatsapp',
  'phone',
  'mobile',
  'mob',
  'telephone',
  'tel',
  'contact',
  'number',
];

const CITY_ALIASES = [
  'city',
  'location',
  'town',
  'place',
  'district',
  'area',
  'branch',
  'address',
];

const DATE_ALIASES = [
  'created time',
  'created date',
  'enquiry date',
  'inquiry date',
  'lead date',
  'submitted at',
  'created at',
  'date',
  'timestamp',
  'time',
];

const DELIMITER_LABELS: Record<string, string> = {
  '\t': 'Tab',
  ',': 'Comma',
  ';': 'Semicolon',
  '|': 'Pipe',
};

const getEnquiryDateInputValue = (item: Enquiry): string => {
  const raw = item.enquiryDate || item.createdAt || '';
  if (!raw) return format(new Date(), 'yyyy-MM-dd');
  const d = new Date(raw);
  if (!isNaN(d.getTime())) return format(d, 'yyyy-MM-dd');
  return String(raw).slice(0, 10);
};

const getDisplayDate = (item: Enquiry): string =>
  safeFormatDate(item.enquiryDate || item.createdAt, 'dd MMM');

const getFullDisplayDate = (item: Enquiry): string =>
  safeFormatDate(item.enquiryDate || item.createdAt, 'dd MMM yyyy');

const formatDisplayPhone = (phone: string): string => {
  const cleaned = String(phone || '').trim();
  const match = cleaned.match(/^(\+91)[\s-]*(\d.*)$/);
  if (match) return `${match[1]} ${match[2]}`;
  return cleaned;
};

const buildImportStateFromText = (
  fileName: string,
  rawText: string,
  explicitDelimiter?: string
): CsvImportState | null => {
  const parsed = parseCsvText(rawText, explicitDelimiter);
  if (parsed.headers.length === 0 || parsed.rows.length === 0) {
    return null;
  }

  return {
    fileName,
    rawText,
    delimiter: parsed.delimiter,
    headers: parsed.headers,
    rawRows: parsed.rows,
    nameCol: detectCsvColumn(parsed.headers, NAME_ALIASES, NAME_EXCLUDED_HEADERS),
    phoneCol: detectCsvColumn(parsed.headers, PHONE_ALIASES),
    cityCol: detectCsvColumn(parsed.headers, CITY_ALIASES),
    dateCol: detectCsvColumn(parsed.headers, DATE_ALIASES),
    skipDuplicates: true,
  };
};

const PAGE_SIZE = 10;

const getPageNumbers = (current: number, total: number): (number | 'ellipsis')[] => {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: (number | 'ellipsis')[] = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);

  if (start > 2) pages.push('ellipsis');
  for (let p = start; p <= end; p += 1) pages.push(p);
  if (end < total - 1) pages.push('ellipsis');
  pages.push(total);
  return pages;
};

const Enquiries: React.FC = () => {
  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [currentPage, setCurrentPage] = useState(1);

  const [search, setSearch] = useState('');
  const [cityFilter, setCityFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Enquiry | null>(null);
  const [viewing, setViewing] = useState<Enquiry | null>(null);
  const [form, setForm] = useState<EnquiryFormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<Enquiry | null>(null);
  const [showClearAllModal, setShowClearAllModal] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);

  const [csvImport, setCsvImport] = useState<CsvImportState | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchEnquiries = useCallback(async () => {
    setLoading(true);
    try {
      const res = await enquiriesApi.getAll({
        search: search.trim() || undefined,
        city: cityFilter !== 'all' ? cityFilter : undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
      });
      setEnquiries(res.data?.enquiries || []);
      setCities(res.data?.cities || []);
      setTotalCount(res.data?.summary?.total ?? res.data?.total ?? 0);
    } catch {
      toast.error('Could not load enquiries');
    } finally {
      setLoading(false);
    }
  }, [search, cityFilter, statusFilter, fromDate, toDate]);

  useEffect(() => {
    fetchEnquiries();
  }, [fetchEnquiries]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, cityFilter, statusFilter, fromDate, toDate]);

  const totalPages = Math.max(1, Math.ceil(enquiries.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIndex = (safePage - 1) * PAGE_SIZE;
  const endIndex = Math.min(startIndex + PAGE_SIZE, enquiries.length);
  const paginatedEnquiries = useMemo(
    () => enquiries.slice(startIndex, endIndex),
    [enquiries, startIndex, endIndex]
  );
  const pageNumbers = useMemo(
    () => getPageNumbers(safePage, totalPages),
    [safePage, totalPages]
  );

  const mappedImportRows = useMemo(() => {
    if (!csvImport) return { valid: [] as EnquiryImportRow[], invalidCount: 0 };

    const valid: EnquiryImportRow[] = [];
    let invalidCount = 0;

    for (const raw of csvImport.rawRows) {
      const name = csvImport.nameCol ? (raw[csvImport.nameCol] || '').trim() : '';
      const phone = csvImport.phoneCol
        ? cleanCsvPhone(raw[csvImport.phoneCol] || '')
        : '';
      const city = csvImport.cityCol ? (raw[csvImport.cityCol] || '').trim() : '';
      const enquiryDate = csvImport.dateCol
        ? (raw[csvImport.dateCol] || '').trim()
        : '';

      if (!name || !phone) {
        invalidCount += 1;
        continue;
      }

      valid.push({ name, phone, city, enquiryDate, source: 'CSV Import' });
    }

    return { valid, invalidCount };
  }, [csvImport]);

  const openNew = () => {
    setEditing(null);
    setForm(emptyForm());
    setShowModal(true);
  };

  const openEdit = (item: Enquiry) => {
    setViewing(null);
    setEditing(item);
    setForm({
      name: item.name,
      phone: item.phone,
      city: item.city || '',
      enquiryDate: getEnquiryDateInputValue(item),
      status: normalizeDisplayStatus(item.status),
      notes: item.notes || '',
    });
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) {
      toast.error('Name is required');
      return;
    }
    if (!form.phone.trim()) {
      toast.error('Phone number is required');
      return;
    }

    try {
      setSaving(true);
      const payload = {
        name: form.name.trim(),
        phone: cleanCsvPhone(form.phone),
        city: form.city.trim(),
        enquiryDate: form.enquiryDate.trim(),
        status: form.status,
        notes: form.notes.trim(),
      };
      if (editing?._id) {
        await enquiriesApi.update(editing._id, payload);
        toast.success('Enquiry updated');
      } else {
        await enquiriesApi.create({ ...payload, source: 'Manual' });
        toast.success('Enquiry added');
      }
      setShowModal(false);
      fetchEnquiries();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Could not save enquiry');
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (item: Enquiry, nextStatus: DisplayStatus) => {
    const currentStatus = normalizeDisplayStatus(item.status);
    if (!item._id || currentStatus === nextStatus) return;

    try {
      setUpdatingStatusId(item._id);
      await enquiriesApi.updateStatus(item._id, nextStatus);
      setEnquiries((prev) => {
        const updated = prev.map((row) =>
          row._id === item._id ? { ...row, status: nextStatus } : row
        );
        if (statusFilter !== 'all' && statusFilter !== nextStatus) {
          return updated.filter((row) => row._id !== item._id);
        }
        return updated;
      });
      toast.success(`Status updated to ${STATUS_META[nextStatus].label}`);
    } catch {
      toast.error('Could not update status');
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget?._id) return;
    try {
      await enquiriesApi.delete(deleteTarget._id);
      toast.success('Enquiry deleted');
      setDeleteTarget(null);
      if (viewing?._id === deleteTarget._id) setViewing(null);
      fetchEnquiries();
    } catch {
      toast.error('Could not delete enquiry');
    }
  };

  const handleClearAll = async () => {
    try {
      setClearingAll(true);
      const res = await enquiriesApi.clearAll();
      toast.success(`Cleared ${res.data?.deletedCount ?? 0} enquiries`);
      setShowClearAllModal(false);
      fetchEnquiries();
    } catch {
      toast.error('Could not clear enquiries');
    } finally {
      setClearingAll(false);
    }
  };

  const handleTriggerCsvUpload = () => {
    fileInputRef.current?.click();
  };

  const handleCsvFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lowerName = file.name.toLowerCase();
    if (!lowerName.endsWith('.csv') && !lowerName.endsWith('.tsv') && !lowerName.endsWith('.txt')) {
      toast.error('Please select a valid .csv file');
      return;
    }

    try {
      const text = await readCsvFileText(file);
      const importState = buildImportStateFromText(file.name, text);
      if (!importState) {
        toast.error('The selected CSV file has no data rows');
        return;
      }

      setCsvImport(importState);
    } catch {
      toast.error('Could not read the CSV file');
    }
  };

  const handleDelimiterChange = (nextDelimiter: string) => {
    if (!csvImport) return;
    const rebuilt = buildImportStateFromText(csvImport.fileName, csvImport.rawText, nextDelimiter);
    if (!rebuilt) {
      toast.error('Could not parse rows with that delimiter');
      return;
    }
    setCsvImport({ ...rebuilt, skipDuplicates: csvImport.skipDuplicates });
  };

  const handleConfirmImport = async () => {
    if (!csvImport) return;
    if (!csvImport.nameCol || !csvImport.phoneCol) {
      toast.error('Please map both First Name and Phone Number columns');
      return;
    }
    if (mappedImportRows.valid.length === 0) {
      toast.error('No valid rows found to import');
      return;
    }

    try {
      setImporting(true);
      const res = await enquiriesApi.bulkImport({
        rows: mappedImportRows.valid,
        fileName: csvImport.fileName,
        skipDuplicates: csvImport.skipDuplicates,
      });
      const result: EnquiryImportResult = res.data;
      const parts = [`Imported ${result.imported} enquiries`];
      if (result.skippedDuplicate > 0) {
        parts.push(
          `${result.skippedDuplicate} duplicate${result.skippedDuplicate > 1 ? 's' : ''} skipped`
        );
      }
      if (result.skippedInvalid > 0) {
        parts.push(`${result.skippedInvalid} invalid skipped`);
      }
      toast.success(parts.join(' · '));
      setCsvImport(null);
      fetchEnquiries();
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Could not import enquiries');
    } finally {
      setImporting(false);
    }
  };

  const handleExportCsv = () => {
    if (enquiries.length === 0) {
      toast.error('No enquiries to export');
      return;
    }

    const filename = `enquiries-${format(new Date(), 'yyyy-MM-dd')}.csv`;
    downloadCsvFile(
      filename,
      ['Name', 'Phone', 'City', 'Date', 'Status', 'Notes'],
      enquiries.map((item) => {
        const displayDate = getFullDisplayDate(item);
        const statusKey = normalizeDisplayStatus(item.status);
        return [
          item.name,
          item.phone,
          item.city || '',
          displayDate === '—' ? '' : displayDate,
          STATUS_META[statusKey].label,
          item.notes || '',
        ];
      })
    );
    toast.success(`Exported ${enquiries.length} enquiries`);
  };

  const hasFilters =
    Boolean(search.trim()) ||
    cityFilter !== 'all' ||
    statusFilter !== 'all' ||
    Boolean(fromDate) ||
    Boolean(toDate);

  const clearFilters = () => {
    setSearch('');
    setCityFilter('all');
    setStatusFilter('all');
    setFromDate('');
    setToDate('');
  };

  return (
    <div>
      {/* Hidden CSV file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values"
        style={{ display: 'none' }}
        onChange={handleCsvFileSelected}
      />

      {/* Header */}
      <div className="page-header">
        <div className="page-header-left">
          <h1 className="page-title">Enquiries</h1>
          <p className="page-subtitle">
            {hasFilters
              ? `Showing ${enquiries.length} of ${totalCount} enquiries`
              : `${totalCount} ${totalCount === 1 ? 'enquiry' : 'enquiries'}`}
          </p>
        </div>
        <div className="page-actions" style={{ display: 'flex', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
          {totalCount > 0 && (
            <button
              id="clear-enquiries-btn"
              className="btn btn-ghost"
              style={{ color: 'var(--color-error)' }}
              onClick={() => setShowClearAllModal(true)}
            >
              <Trash2 size={16} /> Clear All
            </button>
          )}
          <button
            id="import-enquiries-csv-btn"
            className="btn btn-secondary"
            onClick={handleTriggerCsvUpload}
          >
            <Upload size={16} /> Import CSV
          </button>
          <button
            id="export-enquiries-csv-btn"
            className="btn btn-secondary"
            onClick={handleExportCsv}
            disabled={enquiries.length === 0}
          >
            <Download size={16} /> Export CSV
          </button>
          <button id="add-enquiry-btn" className="btn btn-primary" onClick={openNew}>
            <Plus size={16} /> Add Enquiry
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="card" style={{ marginBottom: 'var(--space-4)', padding: 'var(--space-4)' }}>
        <div
          style={{
            display: 'flex',
            gap: 'var(--space-3)',
            flexWrap: 'wrap',
            alignItems: 'flex-end',
          }}
        >
          <div className="form-group" style={{ flex: '1 1 220px', margin: 0 }}>
            <label className="form-label" htmlFor="enquiry-search-filter">Search</label>
            <div className="search-bar">
              <Search size={16} />
              <input
                id="enquiry-search-filter"
                className="form-input"
                placeholder="Search by name, phone, city..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

          <div className="form-group" style={{ minWidth: 150, margin: 0 }}>
            <label className="form-label" htmlFor="enquiry-city-filter">City</label>
            <select
              id="enquiry-city-filter"
              className="form-select"
              value={cityFilter}
              onChange={(e) => setCityFilter(e.target.value)}
            >
              <option value="all">All Cities</option>
              {cities.map((city) => (
                <option key={city} value={city}>
                  {city}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group" style={{ minWidth: 150, margin: 0 }}>
            <label className="form-label" htmlFor="enquiry-status-filter">Status</label>
            <select
              id="enquiry-status-filter"
              className="form-select"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All Status</option>
              {ENQUIRY_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {STATUS_META[status].label}
                </option>
              ))}
            </select>
          </div>

          <div className="form-group" style={{ minWidth: 150, margin: 0 }}>
            <label className="form-label" htmlFor="enquiry-from-date">From Date</label>
            <input
              id="enquiry-from-date"
              type="date"
              className="form-input"
              value={fromDate}
              max={toDate || undefined}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>

          <div className="form-group" style={{ minWidth: 150, margin: 0 }}>
            <label className="form-label" htmlFor="enquiry-to-date">To Date</label>
            <input
              id="enquiry-to-date"
              type="date"
              className="form-input"
              value={toDate}
              min={fromDate || undefined}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>

          {hasFilters && (
            <button
              className="btn btn-ghost btn-sm"
              style={{ height: 38 }}
              onClick={clearFilters}
            >
              <X size={14} /> Clear
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="card" style={{ padding: 0 }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: 'var(--space-12)' }}>
            <div className="spinner spinner-lg" style={{ margin: '0 auto' }} />
          </div>
        ) : enquiries.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon">
              <MessageSquareText size={28} color="var(--color-text-muted)" />
            </div>
            <p className="empty-state-title">
              {hasFilters ? 'No enquiries match your filters' : 'No enquiries yet'}
            </p>
            <p style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-sm)', marginTop: 4 }}>
              {hasFilters
                ? 'Try clearing your search or changing the filters.'
                : 'Import a CSV file to list Name, Phone, City, Date, Status, and Action.'}
            </p>
            {!hasFilters && (
              <div
                style={{
                  display: 'flex',
                  gap: 'var(--space-2)',
                  marginTop: 'var(--space-4)',
                  flexWrap: 'wrap',
                  justifyContent: 'center',
                }}
              >
                <button className="btn btn-primary" onClick={handleTriggerCsvUpload}>
                  <Upload size={16} /> Import CSV
                </button>
                <button className="btn btn-secondary" onClick={openNew}>
                  <Plus size={16} /> Add First Enquiry
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Phone</th>
                  <th>City</th>
                  <th>Date</th>
                  <th>Status</th>
                  <th style={{ width: 120 }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {paginatedEnquiries.map((item, idx) => {
                  const statusKey = normalizeDisplayStatus(item.status);
                  const meta = STATUS_META[statusKey];
                  const isConverted = statusKey === 'converted';

                  return (
                    <tr key={item._id || `${item.phone}-${idx}`}>
                      <td style={{ fontWeight: 500, padding: 'var(--space-3) var(--space-4)' }}>
                        {item.name}
                      </td>
                      <td style={{ padding: 'var(--space-3) var(--space-4)' }}>
                        <a
                          href={`tel:${item.phone}`}
                          style={{
                            color: 'var(--color-text-primary)',
                            fontFamily: 'var(--font-mono)',
                            fontSize: 'var(--text-base)',
                            fontWeight: 400,
                            letterSpacing: '0.02em',
                          }}
                        >
                          {formatDisplayPhone(item.phone)}
                        </a>
                      </td>
                      <td style={{ padding: 'var(--space-3) var(--space-4)' }}>
                        {item.city || <span style={{ color: 'var(--color-text-muted)' }}>—</span>}
                      </td>
                      <td
                        style={{
                          padding: 'var(--space-3) var(--space-4)',
                          color: 'var(--color-text-secondary)',
                          fontSize: 'var(--text-sm)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {getDisplayDate(item)}
                      </td>
                      <td style={{ padding: 'var(--space-3) var(--space-4)' }}>
                        <select
                          aria-label={`Status for ${item.name}`}
                          value={statusKey}
                          disabled={updatingStatusId === item._id}
                          onChange={(e) =>
                            handleStatusChange(item, e.target.value as DisplayStatus)
                          }
                          title="Click to change status"
                          style={{
                            appearance: 'none',
                            WebkitAppearance: 'none',
                            MozAppearance: 'none',
                            backgroundColor: meta.bg,
                            color: meta.color,
                            border: `1px solid ${meta.border}`,
                            borderRadius: 'var(--radius-full)',
                            padding: '4px 12px',
                            fontSize: 'var(--text-xs)',
                            fontWeight: 600,
                            lineHeight: 1.3,
                            cursor: 'pointer',
                            textAlign: 'center',
                            outline: 'none',
                          }}
                        >
                          {ENQUIRY_STATUSES.map((status) => (
                            <option
                              key={status}
                              value={status}
                              style={{
                                backgroundColor: 'var(--color-bg-card)',
                                color: 'var(--color-text-primary)',
                              }}
                            >
                              {STATUS_META[status].label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td style={{ padding: 'var(--space-3) var(--space-4)' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)' }}>
                          {isConverted ? (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              style={{ padding: '4px 8px', fontWeight: 500 }}
                              onClick={() => setViewing(item)}
                            >
                              View
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              style={{ padding: '4px 8px', fontWeight: 500 }}
                              onClick={() => openEdit(item)}
                            >
                              Edit
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            title="Delete enquiry"
                            aria-label={`Delete ${item.name}`}
                            style={{ padding: '4px 6px', color: 'var(--color-error)' }}
                            onClick={() => setDeleteTarget(item)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {!loading && enquiries.length > 0 && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 'var(--space-3)',
              padding: 'var(--space-3) var(--space-4)',
              borderTop: '1px solid var(--color-border)',
            }}
          >
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
              Showing <strong>{startIndex + 1}</strong> to <strong>{endIndex}</strong> of{' '}
              <strong>{enquiries.length}</strong> {enquiries.length === 1 ? 'enquiry' : 'enquiries'}
            </span>

            {totalPages > 1 && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-1)', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={safePage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                >
                  Prev
                </button>
                {pageNumbers.map((page, idx) =>
                  page === 'ellipsis' ? (
                    <span
                      key={`ellipsis-${idx}`}
                      style={{
                        padding: '0 6px',
                        fontSize: 'var(--text-xs)',
                        color: 'var(--color-text-muted)',
                      }}
                    >
                      …
                    </span>
                  ) : (
                    <button
                      key={page}
                      type="button"
                      className={`btn btn-sm ${page === safePage ? 'btn-primary' : 'btn-secondary'}`}
                      style={{ minWidth: 32, padding: '4px 8px' }}
                      onClick={() => setCurrentPage(page)}
                      aria-current={page === safePage ? 'page' : undefined}
                    >
                      {page}
                    </button>
                  )
                )}
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={safePage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* View Details Modal (for Converted enquiries) */}
      {viewing && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">
              <h3 className="modal-title">Enquiry Details</h3>
              <button className="btn btn-ghost btn-icon" onClick={() => setViewing(null)}>
                ✕
              </button>
            </div>
            <div
              className="modal-body"
              style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 'var(--text-lg)', fontWeight: 600 }}>{viewing.name}</span>
                {(() => {
                  const meta = STATUS_META[normalizeDisplayStatus(viewing.status)];
                  return (
                    <span
                      style={{
                        backgroundColor: meta.bg,
                        color: meta.color,
                        border: `1px solid ${meta.border}`,
                        borderRadius: 'var(--radius-full)',
                        padding: '4px 12px',
                        fontSize: 'var(--text-xs)',
                        fontWeight: 600,
                      }}
                    >
                      {meta.label}
                    </span>
                  );
                })()}
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 'var(--space-3)',
                  padding: 'var(--space-4)',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--color-bg-elevated)',
                  fontSize: 'var(--text-sm)',
                }}
              >
                <div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginBottom: 4 }}>
                    Phone
                  </div>
                  <a
                    href={`tel:${viewing.phone}`}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      color: 'var(--color-primary)',
                      fontFamily: 'var(--font-mono)',
                      fontSize: 'var(--text-base)',
                      fontWeight: 400,
                    }}
                  >
                    <Phone size={15} /> {formatDisplayPhone(viewing.phone)}
                  </a>
                </div>
                <div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginBottom: 4 }}>
                    City
                  </div>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <MapPin size={14} color="var(--color-text-muted)" /> {viewing.city || '—'}
                  </span>
                </div>
                <div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginBottom: 4 }}>
                    Date
                  </div>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Calendar size={14} color="var(--color-text-muted)" /> {getFullDisplayDate(viewing)}
                  </span>
                </div>
                <div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginBottom: 4 }}>
                    Source
                  </div>
                  <span>{viewing.source || 'Manual'}</span>
                </div>
              </div>

              {viewing.notes && (
                <div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginBottom: 4 }}>
                    Notes
                  </div>
                  <p style={{ fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)', whiteSpace: 'pre-wrap' }}>
                    {viewing.notes}
                  </p>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => openEdit(viewing)}>
                Edit
              </button>
              <button className="btn btn-primary" onClick={() => setViewing(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Modal */}
      {showModal && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">
              <h3 className="modal-title">{editing ? 'Edit Enquiry' : 'Add Enquiry'}</h3>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowModal(false)}>
                ✕
              </button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              <div className="form-grid form-grid-2">
                <div className="form-group">
                  <label className="form-label">
                    Name <span className="required">*</span>
                  </label>
                  <input
                    className="form-input"
                    value={form.name}
                    onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                    placeholder="Customer first name"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">
                    Phone <span className="required">*</span>
                  </label>
                  <input
                    className="form-input"
                    value={form.phone}
                    onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                    placeholder="9876543210"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">City</label>
                  <input
                    className="form-input"
                    value={form.city}
                    onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
                    placeholder="e.g. Coimbatore"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Date</label>
                  <input
                    type="date"
                    className="form-input"
                    value={form.enquiryDate}
                    onChange={(e) => setForm((f) => ({ ...f, enquiryDate: e.target.value }))}
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Status</label>
                <select
                  className="form-select"
                  value={form.status}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, status: e.target.value as DisplayStatus }))
                  }
                >
                  {ENQUIRY_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {STATUS_META[status].label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Notes (Optional)</label>
                <textarea
                  className="form-textarea"
                  rows={3}
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Call remarks, follow-up date, interest..."
                />
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowModal(false)}>
                Cancel
              </button>
              <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving...' : editing ? 'Update' : 'Add Enquiry'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CSV Import Preview Modal */}
      {csvImport && (
        <div className="modal-overlay">
          <div className="modal modal-lg">
            <div className="modal-header">
              <div>
                <h3 className="modal-title">Import Enquiries from CSV</h3>
                <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginTop: 2 }}>
                  {csvImport.fileName} · {csvImport.rawRows.length} rows · {csvImport.headers.length} columns ({DELIMITER_LABELS[csvImport.delimiter] || 'Auto'}-separated)
                </p>
              </div>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => !importing && setCsvImport(null)}
              >
                ✕
              </button>
            </div>

            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              {/* Column Mapping */}
              <div className="form-grid form-grid-2" style={{ gap: 'var(--space-3)' }}>
                <div className="form-group">
                  <label className="form-label">
                    First Name Column <span className="required">*</span>
                  </label>
                  <select
                    className="form-select"
                    value={csvImport.nameCol}
                    onChange={(e) => setCsvImport((prev) => prev && { ...prev, nameCol: e.target.value })}
                  >
                    <option value="">— Select column —</option>
                    {csvImport.headers.map((header) => (
                      <option key={header} value={header}>
                        {header}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">
                    Phone Number Column <span className="required">*</span>
                  </label>
                  <select
                    className="form-select"
                    value={csvImport.phoneCol}
                    onChange={(e) => setCsvImport((prev) => prev && { ...prev, phoneCol: e.target.value })}
                  >
                    <option value="">— Select column —</option>
                    {csvImport.headers.map((header) => (
                      <option key={header} value={header}>
                        {header}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">City Column</label>
                  <select
                    className="form-select"
                    value={csvImport.cityCol}
                    onChange={(e) => setCsvImport((prev) => prev && { ...prev, cityCol: e.target.value })}
                  >
                    <option value="">— None —</option>
                    {csvImport.headers.map((header) => (
                      <option key={header} value={header}>
                        {header}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label">Date Column</label>
                  <select
                    className="form-select"
                    value={csvImport.dateCol}
                    onChange={(e) => setCsvImport((prev) => prev && { ...prev, dateCol: e.target.value })}
                  >
                    <option value="">— None (use today) —</option>
                    {csvImport.headers.map((header) => (
                      <option key={header} value={header}>
                        {header}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Delimiter + Duplicate option & summary */}
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 'var(--space-3)',
                  padding: 'var(--space-3)',
                  borderRadius: 'var(--radius-md)',
                  background: 'var(--color-bg-elevated)',
                  fontSize: 'var(--text-xs)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)', flexWrap: 'wrap' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 500 }}>
                    <input
                      type="checkbox"
                      checked={csvImport.skipDuplicates}
                      onChange={(e) =>
                        setCsvImport((prev) => prev && { ...prev, skipDuplicates: e.target.checked })
                      }
                    />
                    Skip duplicate phone numbers
                  </label>

                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, color: 'var(--color-text-secondary)' }}>
                    Separator:
                    <select
                      className="form-select"
                      style={{ width: 'auto', padding: '2px 8px', fontSize: 'var(--text-xs)' }}
                      value={csvImport.delimiter}
                      onChange={(e) => handleDelimiterChange(e.target.value)}
                    >
                      <option value={'\t'}>Tab</option>
                      <option value=",">Comma (,)</option>
                      <option value=";">Semicolon (;)</option>
                      <option value="|">Pipe (|)</option>
                    </select>
                  </label>
                </div>

                <div style={{ display: 'flex', gap: 'var(--space-3)', fontWeight: 600 }}>
                  <span style={{ color: 'var(--color-success)' }}>
                    {mappedImportRows.valid.length} ready to import
                  </span>
                  {mappedImportRows.invalidCount > 0 && (
                    <span style={{ color: 'var(--color-warning)' }}>
                      {mappedImportRows.invalidCount} skipped
                    </span>
                  )}
                </div>
              </div>

              {/* Preview Table */}
              <div>
                <p style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)', marginBottom: 'var(--space-2)' }}>
                  Preview (first {Math.min(8, mappedImportRows.valid.length)} rows)
                </p>
                <div className="table-container" style={{ maxHeight: 260, overflowY: 'auto' }}>
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Name</th>
                        <th>Phone</th>
                        <th>City</th>
                        <th>Date</th>
                      </tr>
                    </thead>
                    <tbody>
                      {mappedImportRows.valid.length === 0 ? (
                        <tr>
                          <td
                            colSpan={4}
                            style={{ textAlign: 'center', color: 'var(--color-text-muted)', padding: 'var(--space-6)' }}
                          >
                            Map the First Name and Phone Number columns above to preview rows.
                          </td>
                        </tr>
                      ) : (
                        mappedImportRows.valid.slice(0, 8).map((row, idx) => (
                          <tr key={`${row.phone}-${idx}`}>
                            <td style={{ fontWeight: 600 }}>{row.name}</td>
                            <td style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)' }}>
                              {formatDisplayPhone(row.phone)}
                            </td>
                            <td>{row.city || '—'}</td>
                            <td style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-secondary)', whiteSpace: 'nowrap' }}>
                              {safeFormatDate(row.enquiryDate, 'dd MMM yyyy')}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="modal-footer">
              <button
                className="btn btn-secondary"
                onClick={() => setCsvImport(null)}
                disabled={importing}
              >
                Cancel
              </button>
              <button
                id="confirm-import-enquiries-btn"
                className="btn btn-primary"
                onClick={handleConfirmImport}
                disabled={
                  importing ||
                  !csvImport.nameCol ||
                  !csvImport.phoneCol ||
                  mappedImportRows.valid.length === 0
                }
              >
                {importing
                  ? 'Importing...'
                  : `Import ${mappedImportRows.valid.length} ${mappedImportRows.valid.length === 1 ? 'Enquiry' : 'Enquiries'}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm Modal */}
      {deleteTarget && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">
              <h3 className="modal-title">Delete Enquiry</h3>
              <button className="btn btn-ghost btn-icon" onClick={() => setDeleteTarget(null)}>
                ✕
              </button>
            </div>
            <div className="modal-body">
              <p style={{ color: 'var(--color-text-secondary)' }}>
                Are you sure you want to delete the enquiry from <strong>{deleteTarget.name}</strong> ({deleteTarget.phone})?
              </p>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={handleDelete}>
                Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clear All Confirm Modal */}
      {showClearAllModal && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">
              <h3 className="modal-title">Clear All Enquiries</h3>
              <button
                className="btn btn-ghost btn-icon"
                onClick={() => !clearingAll && setShowClearAllModal(false)}
              >
                ✕
              </button>
            </div>
            <div className="modal-body">
              <p style={{ color: 'var(--color-text-secondary)' }}>
                Are you sure you want to delete all <strong>{totalCount}</strong> enquiries? You can re-import your CSV file afterwards.
              </p>
            </div>
            <div className="modal-footer">
              <button
                className="btn btn-secondary"
                onClick={() => setShowClearAllModal(false)}
                disabled={clearingAll}
              >
                Cancel
              </button>
              <button
                className="btn btn-danger"
                onClick={handleClearAll}
                disabled={clearingAll}
              >
                {clearingAll ? 'Clearing...' : 'Clear All'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Enquiries;
