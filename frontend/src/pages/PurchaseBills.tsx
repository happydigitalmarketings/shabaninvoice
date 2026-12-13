import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  Plus, Search, Edit, Trash2, Receipt, FileText, UploadCloud,
  IndianRupee, CheckCircle2, AlertCircle, TrendingUp, RefreshCw, Filter,
} from 'lucide-react';
import { format } from 'date-fns';
import toast from 'react-hot-toast';
import { purchaseBillsApi } from '../api/purchaseBills.api';
import {
  PURCHASE_CATEGORIES,
  type PurchaseBill,
  type PurchaseBillSummary,
} from '../types/purchaseBill.types';
import { formatCurrency } from '../utils/formatCurrency';
import { safeFormatDate } from '../utils/date.utils';
import { resolveBackendAssetUrl } from '../utils/apiUrl';

interface BillFormState {
  billNumber: string;
  billDate: string;
  vendorName: string;
  vendorGstin: string;
  vendorPhone: string;
  category: string;
  taxableAmount: string;
  gstAmount: string;
  grandTotal: string;
  paymentStatus: 'unpaid' | 'partial' | 'paid';
  amountPaid: string;
  notes: string;
}

const createEmptyForm = (): BillFormState => ({
  billNumber: '',
  billDate: format(new Date(), 'yyyy-MM-dd'),
  vendorName: '',
  vendorGstin: '',
  vendorPhone: '',
  category: 'Raw Materials',
  taxableAmount: '',
  gstAmount: '',
  grandTotal: '',
  paymentStatus: 'unpaid',
  amountPaid: '',
  notes: '',
});

const PurchaseBills: React.FC = () => {
  const [bills, setBills] = useState<PurchaseBill[]>([]);
  const [summary, setSummary] = useState<PurchaseBillSummary>({
    totalAmount: 0,
    totalPaid: 0,
    totalBalance: 0,
    totalGst: 0,
  });
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [payFilter, setPayFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<PurchaseBill | null>(null);
  const [form, setForm] = useState<BillFormState>(createEmptyForm);
  const [selectedPdf, setSelectedPdf] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<PurchaseBill | null>(null);
  const [updatingPaymentId, setUpdatingPaymentId] = useState<string | null>(null);
  const [uploadingRowId, setUploadingRowId] = useState<string | null>(null);
  const rowFileInputRef = useRef<HTMLInputElement>(null);

  const fetchBills = useCallback(async () => {
    setLoading(true);
    try {
      const res = await purchaseBillsApi.getAll({
        search: search || undefined,
        paymentStatus: payFilter !== 'all' ? payFilter : undefined,
        category: categoryFilter !== 'all' ? categoryFilter : undefined,
        from: fromDate || undefined,
        to: toDate || undefined,
      });
      setBills(res.data?.purchaseBills || []);
      setSummary(res.data?.summary || { totalAmount: 0, totalPaid: 0, totalBalance: 0, totalGst: 0 });
    } catch {
      toast.error('Could not load purchase bills');
    } finally {
      setLoading(false);
    }
  }, [search, payFilter, categoryFilter, fromDate, toDate]);

  useEffect(() => {
    fetchBills();
  }, [fetchBills]);

  const openNew = () => {
    setEditing(null);
    setForm(createEmptyForm());
    setSelectedPdf(null);
    setShowModal(true);
  };

  const openEdit = (bill: PurchaseBill) => {
    setEditing(bill);
    setSelectedPdf(null);
    setForm({
      billNumber: bill.billNumber,
      billDate: bill.billDate,
      vendorName: bill.vendorName,
      vendorGstin: bill.vendorGstin || '',
      vendorPhone: bill.vendorPhone || '',
      category: bill.category || 'Raw Materials',
      taxableAmount: bill.taxableAmount ? String(bill.taxableAmount) : '',
      gstAmount: bill.gstAmount ? String(bill.gstAmount) : '',
      grandTotal: String(bill.grandTotal ?? ''),
      paymentStatus: bill.paymentStatus || 'unpaid',
      amountPaid: bill.amountPaid ? String(bill.amountPaid) : '',
      notes: bill.notes || '',
    });
    setShowModal(true);
  };

  const updateTaxOrAmount = (field: 'taxableAmount' | 'gstAmount', value: string) => {
    setForm((prev) => {
      const next = { ...prev, [field]: value };
      const taxable = parseFloat(next.taxableAmount) || 0;
      const gst = parseFloat(next.gstAmount) || 0;
      if (taxable > 0 || gst > 0) {
        next.grandTotal = (taxable + gst).toFixed(2);
      }
      return next;
    });
  };

  const handleSave = async () => {
    if (!form.vendorName.trim()) { toast.error('Vendor / Supplier name is required'); return; }
    if (!form.billNumber.trim()) { toast.error('Bill number is required'); return; }
    if (!form.billDate) { toast.error('Bill date is required'); return; }

    const total = Number(form.grandTotal);
    if (!Number.isFinite(total) || total < 0 || form.grandTotal.trim() === '') {
      toast.error('Valid grand total amount is required');
      return;
    }

    try {
      setSaving(true);
      if (editing?._id) {
        await purchaseBillsApi.update(editing._id, {
          billNumber: form.billNumber.trim(),
          billDate: form.billDate,
          vendorName: form.vendorName.trim(),
          vendorGstin: form.vendorGstin.trim(),
          vendorPhone: form.vendorPhone.trim(),
          category: form.category,
          taxableAmount: Number(form.taxableAmount) || 0,
          gstAmount: Number(form.gstAmount) || 0,
          grandTotal: total,
          paymentStatus: form.paymentStatus,
          amountPaid: form.paymentStatus === 'partial' ? (Number(form.amountPaid) || 0) : undefined,
          notes: form.notes.trim(),
        });
        if (selectedPdf) {
          await purchaseBillsApi.uploadPdf(editing._id, selectedPdf);
        }
        toast.success('Purchase bill updated!');
      } else {
        const fd = new FormData();
        fd.append('billNumber', form.billNumber.trim());
        fd.append('billDate', form.billDate);
        fd.append('vendorName', form.vendorName.trim());
        if (form.vendorGstin.trim()) fd.append('vendorGstin', form.vendorGstin.trim());
        if (form.vendorPhone.trim()) fd.append('vendorPhone', form.vendorPhone.trim());
        fd.append('category', form.category);
        fd.append('taxableAmount', String(Number(form.taxableAmount) || 0));
        fd.append('gstAmount', String(Number(form.gstAmount) || 0));
        fd.append('grandTotal', String(total));
        fd.append('paymentStatus', form.paymentStatus);
        if (form.paymentStatus === 'partial') {
          fd.append('amountPaid', String(Number(form.amountPaid) || 0));
        }
        if (form.notes.trim()) fd.append('notes', form.notes.trim());
        if (selectedPdf) fd.append('pdf', selectedPdf);

        await purchaseBillsApi.create(fd);
        toast.success('Purchase bill added!');
      }
      setShowModal(false);
      fetchBills();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not save purchase bill';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget?._id) return;
    try {
      await purchaseBillsApi.delete(deleteTarget._id);
      toast.success(`Purchase bill "${deleteTarget.billNumber}" deleted`);
      setDeleteTarget(null);
      fetchBills();
    } catch {
      toast.error('Could not delete purchase bill');
    }
  };

  const handleTogglePaymentStatus = async (bill: PurchaseBill) => {
    if (!bill._id) return;
    const nextStatus = bill.paymentStatus === 'paid' ? 'unpaid' : 'paid';
    try {
      setUpdatingPaymentId(bill._id);
      await purchaseBillsApi.setPaymentStatus(bill._id, nextStatus);
      toast.success(`Bill "${bill.billNumber}" marked as ${nextStatus}`);
      fetchBills();
    } catch {
      toast.error('Could not update payment status');
    } finally {
      setUpdatingPaymentId(null);
    }
  };

  const handleRowPdfSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const targetId = uploadingRowId;
    e.target.value = '';
    if (!file || !targetId) return;

    try {
      await purchaseBillsApi.uploadPdf(targetId, file);
      toast.success('Purchase bill PDF attached!');
      fetchBills();
    } catch {
      toast.error('Failed to attach PDF');
    } finally {
      setUploadingRowId(null);
    }
  };

  const handleDownloadPdf = async (bill: PurchaseBill) => {
    if (!bill.pdfAttachment?.url) return;
    const fullUrl = resolveBackendAssetUrl(bill.pdfAttachment.url);
    try {
      const res = await fetch(fullUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = bill.pdfAttachment.originalName || `${bill.billNumber}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => window.URL.revokeObjectURL(blobUrl), 2000);
    } catch {
      window.open(fullUrl, '_blank');
    }
  };

  return (
    <div>
      <input
        ref={rowFileInputRef}
        type="file"
        accept="application/pdf"
        style={{ display: 'none' }}
        onChange={handleRowPdfSelected}
      />

      <div className="page-header">
        <div className="page-header-left">
          <h1 className="page-title">Purchase Bills</h1>
          <p className="page-subtitle">{bills.length} purchase bills found</p>
        </div>
        <div className="page-actions">
          <button id="add-purchase-bill-btn" className="btn btn-primary" onClick={openNew}>
            <Plus size={16} /> Add Purchase Bill
          </button>
        </div>
      </div>

      {/* Summary Stats */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))',
          gap: 'var(--space-4)',
          marginBottom: 'var(--space-4)',
        }}
      >
        {[
          { label: 'Total Purchases', value: formatCurrency(summary.totalAmount), icon: IndianRupee, color: 'var(--color-primary-light)', bg: 'rgba(200,82,26,0.12)' },
          { label: 'Total Paid', value: formatCurrency(summary.totalPaid), icon: CheckCircle2, color: 'var(--color-success)', bg: 'rgba(34,197,94,0.12)' },
          { label: 'Balance Payable', value: formatCurrency(summary.totalBalance), icon: AlertCircle, color: 'var(--color-warning)', bg: 'rgba(245,158,11,0.12)' },
          { label: 'Input GST', value: formatCurrency(summary.totalGst), icon: TrendingUp, color: 'var(--color-info)', bg: 'rgba(59,130,246,0.12)' },
        ].map(({ label, value, icon: Icon, color, bg }) => (
          <div className="stat-card" key={label}>
            <div className="stat-card-icon" style={{ background: bg }}>
              <Icon size={20} color={color} />
            </div>
            <div className="stat-card-value">{value}</div>
            <div className="stat-card-label">{label}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="card" style={{ marginBottom: 'var(--space-4)', padding: 'var(--space-4)' }}>
        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="search-bar" style={{ flex: 1, minWidth: 200 }}>
            <Search size={16} />
            <input
              id="purchase-bill-search"
              className="form-input"
              placeholder="Search by bill #, vendor, GSTIN..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            <input
              type="date"
              className="form-input"
              style={{ width: 'auto', padding: '6px 8px', fontSize: 'var(--text-xs)' }}
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              title="From Date"
            />
            <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>to</span>
            <input
              type="date"
              className="form-input"
              style={{ width: 'auto', padding: '6px 8px', fontSize: 'var(--text-xs)' }}
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              title="To Date"
            />
            {(fromDate || toDate) && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: '2px 6px', fontSize: '11px' }}
                onClick={() => { setFromDate(''); setToDate(''); }}
              >
                Clear
              </button>
            )}

            <Filter size={14} color="var(--color-text-muted)" />
            <select
              className="form-select"
              style={{ width: 'auto' }}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
            >
              <option value="all">All Categories</option>
              {PURCHASE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>

            <select
              className="form-select"
              style={{ width: 'auto' }}
              value={payFilter}
              onChange={(e) => setPayFilter(e.target.value)}
            >
              <option value="all">All Payments</option>
              <option value="unpaid">unpaid</option>
              <option value="partial">partial</option>
              <option value="paid">paid</option>
            </select>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="card" style={{ padding: 0 }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: 'var(--space-12)' }}>
            <div className="spinner spinner-lg" style={{ margin: '0 auto' }} />
          </div>
        ) : bills.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon"><Receipt size={28} color="var(--color-text-muted)" /></div>
            <p className="empty-state-title">No purchase bills found</p>
            <button className="btn btn-primary" style={{ marginTop: 'var(--space-4)' }} onClick={openNew}>
              Add First Purchase Bill
            </button>
          </div>
        ) : (
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Bill #</th>
                  <th>Vendor / Supplier</th>
                  <th>Category</th>
                  <th>Date</th>
                  <th>Taxable</th>
                  <th>GST</th>
                  <th>Total</th>
                  <th>Balance Due</th>
                  <th>Payment</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {bills.map((bill) => {
                  const payCls: Record<string, string> = {
                    unpaid: 'badge badge-unpaid',
                    partial: 'badge badge-partial',
                    paid: 'badge badge-paid',
                  };
                  return (
                    <tr key={bill._id}>
                      <td>
                        <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--color-primary-light)' }}>
                          {bill.billNumber}
                        </span>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{bill.vendorName}</div>
                        {bill.vendorGstin && (
                          <div style={{ fontSize: '11px', color: 'var(--color-text-muted)', fontFamily: 'var(--font-mono)' }}>
                            {bill.vendorGstin}
                          </div>
                        )}
                      </td>
                      <td>
                        <span className="badge badge-draft" style={{ fontSize: '11px', fontWeight: 600 }}>
                          {bill.category || 'Raw Materials'}
                        </span>
                      </td>
                      <td style={{ color: 'var(--color-text-secondary)' }}>
                        {safeFormatDate(bill.billDate, 'dd MMM yyyy')}
                      </td>
                      <td>{formatCurrency(bill.taxableAmount || 0)}</td>
                      <td>{formatCurrency(bill.gstAmount || 0)}</td>
                      <td style={{ fontWeight: 600 }}>{formatCurrency(bill.grandTotal)}</td>
                      <td style={{ color: bill.balanceDue > 0 ? 'var(--color-warning)' : 'var(--color-success)' }}>
                        {formatCurrency(bill.balanceDue)}
                      </td>
                      <td>
                        <button
                          type="button"
                          className={payCls[bill.paymentStatus] || 'badge badge-unpaid'}
                          style={{ cursor: updatingPaymentId === bill._id ? 'wait' : 'pointer', font: 'inherit' }}
                          onClick={() => handleTogglePaymentStatus(bill)}
                          disabled={updatingPaymentId === bill._id}
                          title={`Click to mark as ${bill.paymentStatus === 'paid' ? 'unpaid' : 'paid'}`}
                        >
                          {bill.paymentStatus} <RefreshCw size={11} />
                        </button>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '4px', justifyContent: 'flex-end', alignItems: 'center' }}>
                          {bill.pdfAttachment?.url ? (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              style={{ color: 'var(--color-primary-light)', padding: '4px 8px' }}
                              onClick={() => handleDownloadPdf(bill)}
                              title={`Download ${bill.pdfAttachment.originalName}`}
                            >
                              <FileText size={14} /> PDF
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-ghost btn-sm"
                              style={{ color: 'var(--color-primary-light)', padding: '4px 8px' }}
                              onClick={() => {
                                setUploadingRowId(bill._id!);
                                rowFileInputRef.current?.click();
                              }}
                              title="Attach bill PDF"
                            >
                              <UploadCloud size={14} /> Upload PDF
                            </button>
                          )}
                          <button className="btn btn-ghost btn-sm" onClick={() => openEdit(bill)} title="Edit">
                            <Edit size={14} />
                          </button>
                          <button
                            className="btn btn-ghost btn-sm"
                            style={{ color: 'var(--color-error)' }}
                            onClick={() => setDeleteTarget(bill)}
                            title="Delete"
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
      </div>

      {/* Add / Edit Modal */}
      {showModal && (
        <div className="modal-overlay">
          <div className="modal modal-lg">
            <div className="modal-header">
              <h3 className="modal-title">{editing ? 'Edit Purchase Bill' : 'Add Purchase Bill'}</h3>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              <div className="form-grid form-grid-2">
                <div className="form-group">
                  <label className="form-label">Vendor / Supplier Name <span className="required">*</span></label>
                  <input
                    className="form-input"
                    value={form.vendorName}
                    onChange={(e) => setForm((f) => ({ ...f, vendorName: e.target.value }))}
                    placeholder="Supplier or company name"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Bill Number <span className="required">*</span></label>
                  <input
                    className="form-input"
                    value={form.billNumber}
                    onChange={(e) => setForm((f) => ({ ...f, billNumber: e.target.value }))}
                    placeholder="e.g. PUR-001"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Bill Date <span className="required">*</span></label>
                  <input
                    type="date"
                    className="form-input"
                    value={form.billDate}
                    onChange={(e) => setForm((f) => ({ ...f, billDate: e.target.value }))}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Category</label>
                  <select
                    className="form-select"
                    value={form.category}
                    onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
                  >
                    {PURCHASE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Vendor GSTIN</label>
                  <input
                    className="form-input"
                    value={form.vendorGstin}
                    onChange={(e) => setForm((f) => ({ ...f, vendorGstin: e.target.value.toUpperCase() }))}
                    placeholder="22AAAAA0000A1Z5"
                    maxLength={15}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Vendor Phone</label>
                  <input
                    className="form-input"
                    value={form.vendorPhone}
                    onChange={(e) => setForm((f) => ({ ...f, vendorPhone: e.target.value }))}
                    placeholder="9876543210"
                  />
                </div>
              </div>

              <div className="form-grid form-grid-3">
                <div className="form-group">
                  <label className="form-label">Taxable Amount (₹)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    className="form-input"
                    value={form.taxableAmount}
                    onChange={(e) => updateTaxOrAmount('taxableAmount', e.target.value)}
                    placeholder="0.00"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">GST Amount (₹)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    className="form-input"
                    value={form.gstAmount}
                    onChange={(e) => updateTaxOrAmount('gstAmount', e.target.value)}
                    placeholder="0.00"
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Grand Total (₹) <span className="required">*</span></label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    className="form-input"
                    value={form.grandTotal}
                    onChange={(e) => setForm((f) => ({ ...f, grandTotal: e.target.value }))}
                    placeholder="0.00"
                  />
                </div>
              </div>

              <div className="form-grid form-grid-2">
                <div className="form-group">
                  <label className="form-label">Payment Status</label>
                  <select
                    className="form-select"
                    value={form.paymentStatus}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        paymentStatus: e.target.value as 'unpaid' | 'partial' | 'paid',
                      }))
                    }
                  >
                    <option value="unpaid">Unpaid</option>
                    <option value="partial">Partial</option>
                    <option value="paid">Paid</option>
                  </select>
                </div>
                {form.paymentStatus === 'partial' && (
                  <div className="form-group">
                    <label className="form-label">Amount Paid (₹)</label>
                    <input
                      type="number"
                      min={0}
                      step={0.01}
                      className="form-input"
                      value={form.amountPaid}
                      onChange={(e) => setForm((f) => ({ ...f, amountPaid: e.target.value }))}
                      placeholder="0.00"
                    />
                  </div>
                )}
              </div>

              <div className="form-group">
                <label className="form-label">Notes (Optional)</label>
                <textarea
                  className="form-textarea"
                  rows={2}
                  value={form.notes}
                  onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
                  placeholder="Optional remarks or item summary"
                />
              </div>

              <div className="form-group">
                <label className="form-label">Attach Bill PDF (Optional)</label>
                <input
                  type="file"
                  accept="application/pdf"
                  className="form-input"
                  onChange={(e) => setSelectedPdf(e.target.files?.[0] || null)}
                />
                {editing?.pdfAttachment?.originalName && !selectedPdf && (
                  <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>
                    Current PDF: {editing.pdfAttachment.originalName}
                  </span>
                )}
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving...' : editing ? 'Update Bill' : 'Add Purchase Bill'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm */}
      {deleteTarget && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">
              <h3 className="modal-title">Delete Purchase Bill</h3>
              <button className="btn btn-ghost btn-icon" onClick={() => setDeleteTarget(null)}>✕</button>
            </div>
            <div className="modal-body">
              <p style={{ color: 'var(--color-text-secondary)' }}>
                Are you sure you want to delete purchase bill <strong>{deleteTarget.billNumber}</strong> from{' '}
                <strong>{deleteTarget.vendorName}</strong>?
              </p>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setDeleteTarget(null)}>Cancel</button>
              <button className="btn btn-danger" onClick={handleDelete}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PurchaseBills;
