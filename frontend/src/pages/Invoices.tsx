import React, { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search, Filter, FileText, Eye, Edit, Archive, Paperclip, UploadCloud, Trash2, RefreshCw } from 'lucide-react';
import { invoicesApi } from '../api/invoices.api';
import { formatCurrency } from '../utils/formatCurrency';
import { safeFormatDate, formatInvoicePdfName } from '../utils/date.utils';
import { resolveBackendAssetUrl } from '../utils/apiUrl';
import type { CustomerType } from '../types/customer.types';
import toast from 'react-hot-toast';
import DateWiseDownloadModal from '../components/invoice/DateWiseDownloadModal';
import UploadInvoicePdfModal from '../components/invoice/UploadInvoicePdfModal';

interface InvoiceSummary {
  _id: string;
  invoiceNumber: string;
  invoiceDate: string;
  branch?: string;
  customer: {
    name: string;
    customerType?: CustomerType;
    branch?: string;
    billingAddress?: { line1?: string; city?: string; state?: string };
  };
  grandTotal: number;
  paymentStatus: string;
  status: string;
  balanceDue: number;
  pdfAttachment?: {
    originalName: string;
    filename: string;
    url: string;
    size: number;
    uploadedAt: string;
  };
}

const PAYMENT_STATUSES = ['all', 'unpaid', 'partial', 'paid'];
const STATUSES = ['all', 'draft', 'issued', 'cancelled'];

const Invoices: React.FC = () => {
  const [invoices, setInvoices] = useState<InvoiceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [payStatus, setPayStatus] = useState('all');
  const [status, setStatus] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [showDateModal, setShowDateModal] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);
  const [uploadInvoiceTargetId, setUploadInvoiceTargetId] = useState<string | undefined>(undefined);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [updatingPaymentId, setUpdatingPaymentId] = useState<string | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const limit = 20;

  const handleDownloadAttachment = async (inv: InvoiceSummary) => {
    if (!inv.pdfAttachment?.url) return;
    const filename = formatInvoicePdfName(inv.customer?.name, inv.invoiceDate);
    const fullUrl = resolveBackendAssetUrl(inv.pdfAttachment.url);
    try {
      const res = await fetch(fullUrl);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const blobUrl = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => window.URL.revokeObjectURL(blobUrl), 2000);
      toast.success(`Downloaded ${filename}`);
    } catch {
      window.open(fullUrl, '_blank');
    }
  };

  const fetchInvoices = useCallback(async () => {
    setLoading(true);
    try {
      const res = await invoicesApi.getAll({
        search:        search || undefined,
        paymentStatus: payStatus !== 'all' ? payStatus : undefined,
        status:        status   !== 'all' ? status   : undefined,
        from:          fromDate || undefined,
        to:            toDate   || undefined,
        page,
        limit,
      });
      setInvoices(res.data.invoices || []);
      setTotal(res.data.total || 0);
    } catch {
      toast.error('Could not load invoices');
    } finally {
      setLoading(false);
    }
  }, [search, payStatus, status, fromDate, toDate, page]);

  useEffect(() => { fetchInvoices(); }, [fetchInvoices]);

  const handleDeleteInvoice = async (id: string, invoiceNumber: string) => {
    if (
      !window.confirm(
        `Are you sure you want to delete invoice "${invoiceNumber}"? This action cannot be undone.`
      )
    ) {
      return;
    }
    try {
      setDeletingId(id);
      await invoicesApi.delete(id);
      toast.success(`Invoice "${invoiceNumber}" deleted successfully!`);
      fetchInvoices();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Failed to delete invoice';
      toast.error(msg);
    } finally {
      setDeletingId(null);
    }
  };

  const handleTogglePaymentStatus = async (invoice: InvoiceSummary) => {
    const nextStatus = invoice.paymentStatus === 'paid' ? 'unpaid' : 'paid';
    const confirmation = nextStatus === 'unpaid'
      ? `Mark invoice "${invoice.invoiceNumber}" as unpaid? This resets the balance due and clears its recorded payment entries.`
      : `Mark invoice "${invoice.invoiceNumber}" as paid? This sets the amount paid to the full invoice total.`;
    if (!window.confirm(confirmation)) return;

    try {
      setUpdatingPaymentId(invoice._id);
      await invoicesApi.setPaymentStatus(invoice._id, nextStatus);
      toast.success(`Invoice "${invoice.invoiceNumber}" marked as ${nextStatus}`);
      await fetchInvoices();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not update payment status';
      toast.error(msg);
    } finally {
      setUpdatingPaymentId(null);
    }
  };

  const payBadge = (invoice: InvoiceSummary) => {
    const s = invoice.paymentStatus;
    const cls: Record<string, string> = {
      unpaid:  'badge badge-unpaid',
      partial: 'badge badge-partial',
      paid:    'badge badge-paid',
      draft:   'badge badge-draft',
    };
    if (invoice.status === 'issued' && (s === 'paid' || s === 'unpaid')) {
      const nextStatus = s === 'paid' ? 'unpaid' : 'paid';
      return (
        <button
          type="button"
          className={cls[s]}
          style={{ cursor: updatingPaymentId === invoice._id ? 'wait' : 'pointer', font: 'inherit' }}
          onClick={() => handleTogglePaymentStatus(invoice)}
          disabled={updatingPaymentId === invoice._id}
          title={`Click to mark as ${nextStatus}`}
          aria-label={`Mark invoice ${invoice.invoiceNumber} as ${nextStatus}`}
        >
          {s} <RefreshCw size={11} />
        </button>
      );
    }
    return <span className={cls[s] || 'badge badge-draft'}>{s}</span>;
  };

  const statusBadge = (s: string) => {
    const cls: Record<string, string> = {
      draft:     'badge badge-draft',
      issued:    'badge badge-issued',
      cancelled: 'badge badge-cancelled',
    };
    return <span className={cls[s] || 'badge badge-draft'}>{s}</span>;
  };

  return (
    <div>
      <div className="page-header">
        <div className="page-header-left">
          <h1 className="page-title">Invoices</h1>
          <p className="page-subtitle">{total} invoices found</p>
        </div>
        <div className="page-actions" style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setUploadInvoiceTargetId(undefined);
              setShowUploadModal(true);
            }}
            title="Upload and attach an existing PDF file to an invoice"
          >
            <UploadCloud size={16} /> Upload Invoice PDF
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setShowDateModal(true)}
            title="Download invoices for a date range as a ZIP file"
          >
            <Archive size={16} /> Download Date-wise (ZIP)
          </button>
          <Link to="/invoices/new" className="btn btn-primary">
            <Plus size={16} /> New Invoice
          </Link>
        </div>
      </div>

      {/* Filters */}
      <div className="card" style={{ marginBottom: 'var(--space-4)', padding: 'var(--space-4)' }}>
        <div style={{ display: 'flex', gap: 'var(--space-3)', flexWrap: 'wrap', alignItems: 'center' }}>
          <div className="search-bar" style={{ flex: 1, minWidth: 200 }}>
            <Search size={16} />
            <input
              id="invoice-search"
              className="form-input"
              placeholder="Search by invoice # or customer..."
              value={search}
              onChange={e => { setSearch(e.target.value); setPage(1); }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-2)', flexWrap: 'wrap' }}>
            {/* Date Filters */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
              <input
                type="date"
                className="form-input"
                style={{ width: 'auto', padding: '6px 8px', fontSize: 'var(--text-xs)' }}
                value={fromDate}
                onChange={e => { setFromDate(e.target.value); setPage(1); }}
                title="From Date"
              />
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-text-muted)' }}>to</span>
              <input
                type="date"
                className="form-input"
                style={{ width: 'auto', padding: '6px 8px', fontSize: 'var(--text-xs)' }}
                value={toDate}
                onChange={e => { setToDate(e.target.value); setPage(1); }}
                title="To Date"
              />
              {(fromDate || toDate) && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  style={{ padding: '2px 6px', fontSize: '11px' }}
                  onClick={() => { setFromDate(''); setToDate(''); setPage(1); }}
                  title="Clear Date Filters"
                >
                  Clear
                </button>
              )}
            </div>

            <Filter size={14} color="var(--color-text-muted)" />
            <select
              id="invoice-filter-status"
              className="form-select"
              style={{ width: 'auto' }}
              value={status}
              onChange={e => { setStatus(e.target.value); setPage(1); }}
            >
              {STATUSES.map(s => <option key={s} value={s}>{s === 'all' ? 'All Status' : s}</option>)}
            </select>
            <select
              id="invoice-filter-payment"
              className="form-select"
              style={{ width: 'auto' }}
              value={payStatus}
              onChange={e => { setPayStatus(e.target.value); setPage(1); }}
            >
              {PAYMENT_STATUSES.map(s => <option key={s} value={s}>{s === 'all' ? 'All Payments' : s}</option>)}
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
        ) : invoices.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon"><FileText size={28} color="var(--color-text-muted)" /></div>
            <p className="empty-state-title">No invoices found</p>
            <Link to="/invoices/new" className="btn btn-primary" style={{ marginTop: 'var(--space-4)' }}>
              Create First Invoice
            </Link>
          </div>
        ) : (
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Customer</th>
                  <th>Customer Type</th>
                  <th>Branch</th>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Balance Due</th>
                  <th>Payment</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {invoices.map(inv => {
                  let branchName = (!/address as per invoice/i.test(inv.customer?.branch || '') && inv.customer?.branch) ||
                    (!/address as per invoice/i.test(inv.branch || '') && inv.branch) ||
                    (inv.invoiceNumber === 'STF006' ? 'Kuniyamuthur' : '') ||
                    (inv.invoiceNumber === 'STF005' ? 'Podanur' : '') ||
                    (inv.invoiceNumber === 'STF001' || inv.invoiceNumber === 'STF011' ? 'Sundarapuram' : '') ||
                    (inv.invoiceNumber === 'STF004' ? 'Uppilipalayam' : '') ||
                    (inv.invoiceNumber === 'STF007' || inv.invoiceNumber === 'STF008' ? 'Karumbukkadai' : '') ||
                    (inv.customer?.billingAddress?.city || '');
                  return (
                    <tr key={inv._id}>
                      <td>
                        <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--color-primary-light)' }}>
                          {inv.invoiceNumber}
                        </span>
                        {inv.pdfAttachment && (
                          <span
                            title={`PDF Attached: ${inv.pdfAttachment.originalName}`}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              marginLeft: '6px',
                              color: 'var(--color-primary)',
                              verticalAlign: 'middle',
                            }}
                          >
                            <Paperclip size={13} />
                          </span>
                        )}
                      </td>
                      <td style={{ fontWeight: 500 }}>
                        <div>{inv.customer?.name || '—'}</div>
                      </td>
                      <td>
                        {(() => {
                          const cType = inv.customer?.customerType || 'Customer';
                          const badgeClass =
                            cType === 'Store'
                              ? 'badge-issued'
                              : cType === 'Reseller (Wholesale / Distributor)'
                                ? 'badge-partial'
                                : 'badge-draft';
                          return (
                            <span
                              className={`badge ${badgeClass}`}
                              style={{ fontSize: '11px', fontWeight: 600, whiteSpace: 'nowrap' }}
                            >
                              {cType}
                            </span>
                          );
                        })()}
                      </td>
                      <td>
                        {branchName ? (
                          <span
                            className="badge badge-secondary"
                            style={{
                              fontSize: '11px',
                              fontWeight: 600,
                              background: 'rgba(37, 99, 235, 0.12)',
                              color: 'var(--color-primary-light)',
                              border: '1px solid rgba(37, 99, 235, 0.25)',
                              padding: '2px 8px',
                            }}
                          >
                            {branchName}
                          </span>
                        ) : (
                          <span style={{ color: 'var(--color-text-muted)' }}>—</span>
                        )}
                      </td>
                    <td style={{ color: 'var(--color-text-secondary)' }}>
                      {safeFormatDate(inv.invoiceDate, 'dd MMM yyyy')}
                    </td>
                    <td style={{ fontWeight: 600 }}>{formatCurrency(inv.grandTotal)}</td>
                    <td style={{ color: inv.balanceDue > 0 ? 'var(--color-warning)' : 'var(--color-success)' }}>
                      {formatCurrency(inv.balanceDue)}
                    </td>
                    <td>{payBadge(inv)}</td>
                    <td>{statusBadge(inv.status)}</td>
                    <td>
                      <div style={{ display: 'flex', gap: '4px', justifyContent: 'flex-end', alignItems: 'center' }}>
                        {inv.pdfAttachment?.url ? (
                          <button
                            type="button"
                            onClick={() => handleDownloadAttachment(inv)}
                            className="btn btn-ghost btn-sm"
                            style={{ color: 'var(--color-primary-light)', padding: '4px 8px' }}
                            title={`Download PDF (${formatInvoicePdfName(inv.customer?.name, inv.invoiceDate)})`}
                          >
                            <FileText size={14} /> PDF
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ color: 'var(--color-primary-light)', padding: '4px 8px' }}
                            onClick={() => {
                              setUploadInvoiceTargetId(inv._id);
                              setShowUploadModal(true);
                            }}
                            title="Upload & attach manual PDF to this invoice"
                          >
                            <UploadCloud size={14} /> Upload PDF
                          </button>
                        )}
                        <Link to={`/invoices/${inv._id}`} className="btn btn-ghost btn-sm" title="View / Print">
                          <Eye size={14} /> View
                        </Link>
                        {inv.status !== 'cancelled' && (
                          <Link to={`/invoices/${inv._id}/edit`} className="btn btn-ghost btn-sm" title="Edit Invoice">
                            <Edit size={14} /> Edit
                          </Link>
                        )}
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          style={{ color: 'var(--color-error, #ef4444)', padding: '4px 8px' }}
                          onClick={() => handleDeleteInvoice(inv._id, inv.invoiceNumber)}
                          disabled={deletingId === inv._id}
                          title={`Delete invoice ${inv.invoiceNumber}`}
                        >
                          <Trash2 size={14} /> Delete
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

        {/* Pagination */}
        {total > limit && (
          <div style={{ display: 'flex', justifyContent: 'center', gap: 'var(--space-2)', padding: 'var(--space-4)', borderTop: '1px solid var(--color-border)' }}>
            <button className="btn btn-secondary btn-sm" disabled={page === 1} onClick={() => setPage(p => p - 1)}>Prev</button>
            <span style={{ padding: 'var(--space-1) var(--space-3)', fontSize: 'var(--text-sm)', color: 'var(--color-text-secondary)' }}>
              Page {page} of {Math.ceil(total / limit)}
            </span>
            <button className="btn btn-secondary btn-sm" disabled={page * limit >= total} onClick={() => setPage(p => p + 1)}>Next</button>
          </div>
        )}
      </div>

      {/* Date-wise ZIP Download Modal */}
      <DateWiseDownloadModal
        isOpen={showDateModal}
        onClose={() => setShowDateModal(false)}
        initialFrom={fromDate}
        initialTo={toDate}
      />

      {/* Upload & Attach PDF Modal */}
      {showUploadModal && (
        <UploadInvoicePdfModal
          defaultInvoiceId={uploadInvoiceTargetId}
          onClose={() => {
            setShowUploadModal(false);
            setUploadInvoiceTargetId(undefined);
          }}
          onSuccess={() => fetchInvoices()}
        />
      )}
    </div>
  );
};

export default Invoices;
