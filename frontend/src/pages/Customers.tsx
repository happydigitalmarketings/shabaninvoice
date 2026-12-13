import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Search, Edit, Trash2, Users, Store, Briefcase, FileText } from 'lucide-react';
import { customersApi } from '../api/customers.api';
import { CUSTOMER_TYPES, type Customer, type CustomerType } from '../types/customer.types';
import { Link } from 'react-router-dom';
import toast from 'react-hot-toast';

const INDIAN_STATES = [
  'Andhra Pradesh','Arunachal Pradesh','Assam','Bihar','Chhattisgarh','Goa',
  'Gujarat','Haryana','Himachal Pradesh','Jharkhand','Karnataka','Kerala',
  'Madhya Pradesh','Maharashtra','Manipur','Meghalaya','Mizoram','Nagaland',
  'Odisha','Punjab','Rajasthan','Sikkim','Tamil Nadu','Telangana','Tripura',
  'Uttar Pradesh','Uttarakhand','West Bengal','Delhi','Jammu & Kashmir','Ladakh',
  'Chandigarh','Puducherry',
];

const STATE_CODES: Record<string, string> = {
  'Andhra Pradesh':'37','Arunachal Pradesh':'12','Assam':'18','Bihar':'10',
  'Chhattisgarh':'22','Goa':'30','Gujarat':'24','Haryana':'06',
  'Himachal Pradesh':'02','Jharkhand':'20','Karnataka':'29','Kerala':'32',
  'Madhya Pradesh':'23','Maharashtra':'27','Manipur':'14','Meghalaya':'17',
  'Mizoram':'15','Nagaland':'13','Odisha':'21','Punjab':'03','Rajasthan':'08',
  'Sikkim':'11','Tamil Nadu':'33','Telangana':'36','Tripura':'16',
  'Uttar Pradesh':'09','Uttarakhand':'05','West Bengal':'19','Delhi':'07',
  'Jammu & Kashmir':'01','Ladakh':'38','Chandigarh':'04','Puducherry':'34',
};

const TYPE_META: Record<CustomerType, { plural: string; singular: string; subtitle: string }> = {
  Customer: { plural: 'Customers', singular: 'Customer', subtitle: 'customers' },
  Store: { plural: 'Stores', singular: 'Store', subtitle: 'stores' },
  'Reseller (Wholesale / Distributor)': {
    plural: 'Resellers',
    singular: 'Reseller',
    subtitle: 'resellers (wholesale / distributor)',
  },
};

const emptyForm = (defaultType: CustomerType = 'Customer'): Omit<Customer, '_id' | 'createdAt' | 'updatedAt'> => ({
  name: '', customerType: defaultType, sellingPrice: null, branch: '', gstin: '', phone: '', email: '',
  sameAsBilling: true,
  billingAddress: { line1: '', line2: '', city: '', state: 'Tamil Nadu', stateCode: '33', pincode: '' },
});

interface CustomersProps {
  filterType?: CustomerType;
}

const Customers: React.FC<CustomersProps> = ({ filterType = 'Customer' }) => {
  const meta = TYPE_META[filterType];
  const EmptyIcon = filterType === 'Store' ? Store : filterType === 'Reseller (Wholesale / Distributor)' ? Briefcase : Users;

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch]       = useState('');
  const [loading, setLoading]     = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing]     = useState<Customer | null>(null);
  const [form, setForm]           = useState(() => emptyForm(filterType));
  const [saving, setSaving]       = useState(false);
  const [deleteId, setDeleteId]   = useState<string | null>(null);
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});
  const [savingPriceId, setSavingPriceId] = useState<string | null>(null);

  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await customersApi.getAll(search || undefined, filterType);
      const list: Customer[] = res.data || [];
      setCustomers(list);
      const drafts: Record<string, string> = {};
      list.forEach(c => {
        if (c._id) drafts[c._id] = c.sellingPrice != null ? String(c.sellingPrice) : '';
      });
      setPriceDrafts(drafts);
    } catch { toast.error(`Could not load ${meta.subtitle}`); }
    finally { setLoading(false); }
  }, [search, filterType, meta.subtitle]);

  useEffect(() => { fetchCustomers(); }, [fetchCustomers]);

  const openNew = () => {
    setEditing(null);
    setForm(emptyForm(filterType));
    setShowModal(true);
  };

  const openEdit = (c: Customer) => {
    setEditing(c);
    let b = c.branch || '';
    if (/address as per invoice/i.test(b)) b = '';
    setForm({
      name:           c.name,
      customerType:   c.customerType || 'Customer',
      sellingPrice:   c.sellingPrice ?? null,
      branch:         b,
      gstin:          c.gstin || '',
      phone:          c.phone || '',
      email:          c.email || '',
      sameAsBilling:  c.sameAsBilling,
      billingAddress: c.billingAddress,
      shippingAddress: c.shippingAddress,
    });
    setShowModal(true);
  };

  const handleSave = async () => {
    if (!form.name.trim()) { toast.error(`${meta.singular} name is required`); return; }
    try {
      setSaving(true);
      if (editing?._id) {
        await customersApi.update(editing._id, form);
        toast.success(`${meta.singular} updated!`);
      } else {
        await customersApi.create(form);
        toast.success(`${meta.singular} added!`);
      }
      setShowModal(false);
      fetchCustomers();
    } catch { toast.error(`Could not save ${meta.singular.toLowerCase()}`); }
    finally { setSaving(false); }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await customersApi.delete(deleteId);
      toast.success(`${meta.singular} deleted`);
      setDeleteId(null);
      fetchCustomers();
    } catch { toast.error(`Could not delete ${meta.singular.toLowerCase()}`); }
  };

  const setField = (field: string, value: string) => {
    setForm(f => ({ ...f, [field]: value }));
  };

  const setBillingField = (field: string, value: string) => {
    setForm(f => ({
      ...f,
      billingAddress: { ...f.billingAddress, [field]: value },
    }));
  };

  const handleStateChange = (state: string) => {
    setBillingField('state', state);
    setBillingField('stateCode', STATE_CODES[state] || '');
  };

  const handleInlinePriceSave = async (c: Customer) => {
    if (!c._id) return;
    const raw = (priceDrafts[c._id] ?? '').trim();
    const nextPrice = raw === '' ? null : Number(raw);
    if (nextPrice !== null && (!Number.isFinite(nextPrice) || nextPrice < 0)) {
      toast.error('Selling price must be 0 or greater');
      setPriceDrafts(prev => ({
        ...prev,
        [c._id!]: c.sellingPrice != null ? String(c.sellingPrice) : '',
      }));
      return;
    }

    const prevPrice = c.sellingPrice ?? null;
    if (nextPrice === prevPrice) return;

    try {
      setSavingPriceId(c._id);
      await customersApi.update(c._id, { sellingPrice: nextPrice });
      setCustomers(prev =>
        prev.map(item => (item._id === c._id ? { ...item, sellingPrice: nextPrice } : item))
      );
      toast.success(
        nextPrice != null ? `Selling price updated to ₹${nextPrice}` : 'Selling price cleared'
      );
    } catch {
      toast.error('Could not update selling price');
      setPriceDrafts(prev => ({
        ...prev,
        [c._id!]: prevPrice != null ? String(prevPrice) : '',
      }));
    } finally {
      setSavingPriceId(null);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div className="page-header-left">
          <h1 className="page-title">{meta.plural}</h1>
          <p className="page-subtitle">{customers.length} {meta.subtitle}</p>
        </div>
        <div className="page-actions">
          <button id="add-customer-btn" className="btn btn-primary" onClick={openNew}>
            <Plus size={16} /> Add {meta.singular}
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="card" style={{ marginBottom: 'var(--space-4)', padding: 'var(--space-4)' }}>
        <div className="search-bar">
          <Search size={16} />
          <input id="customer-search-filter" className="form-input" placeholder="Search by name, GSTIN, phone..."
            value={search} onChange={e => setSearch(e.target.value)} />
        </div>
      </div>

      {/* Table */}
      <div className="card" style={{ padding: 0 }}>
        {loading ? (
          <div style={{ textAlign: 'center', padding: 'var(--space-12)' }}>
            <div className="spinner spinner-lg" style={{ margin: '0 auto' }} />
          </div>
        ) : customers.length === 0 ? (
          <div className="empty-state">
            <div className="empty-state-icon"><EmptyIcon size={28} color="var(--color-text-muted)" /></div>
            <p className="empty-state-title">No {meta.plural.toLowerCase()} found</p>
            <button className="btn btn-primary" style={{ marginTop: 'var(--space-4)' }} onClick={openNew}>
              Add First {meta.singular}
            </button>
          </div>
        ) : (
          <div className="table-container">
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type</th>
                  <th>Selling Price (₹)</th>
                  <th>Branch</th>
                  <th>GSTIN</th>
                  <th>Phone</th>
                  <th>City</th>
                  <th>State</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {customers.map(c => (
                  <tr key={c._id}>
                    <td style={{ fontWeight: 600 }}>{c.name}</td>
                    <td>
                      <span className="badge badge-issued" style={{ fontSize: '11px', fontWeight: 600 }}>
                        {c.customerType || 'Customer'}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <span style={{ color: 'var(--color-text-muted)', fontSize: 'var(--text-xs)' }}>₹</span>
                        <input
                          type="number"
                          min={0}
                          step={0.01}
                          aria-label={`Selling price for ${c.name}`}
                          className="form-input"
                          style={{ width: 92, padding: '4px 8px', fontSize: 'var(--text-xs)' }}
                          placeholder="Default"
                          disabled={savingPriceId === c._id}
                          value={c._id ? (priceDrafts[c._id] ?? '') : ''}
                          onChange={e => {
                            if (!c._id) return;
                            const val = e.target.value;
                            setPriceDrafts(prev => ({ ...prev, [c._id!]: val }));
                          }}
                          onBlur={() => handleInlinePriceSave(c)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') {
                              e.currentTarget.blur();
                            }
                          }}
                        />
                      </div>
                    </td>
                    <td>
                      <span className="badge badge-secondary" style={{ fontSize: '11px', fontWeight: 600 }}>
                        {(!/address as per invoice/i.test(c.branch || '') && c.branch) || c.billingAddress?.city || '—'}
                      </span>
                    </td>
                    <td style={{ fontFamily: 'var(--font-mono)', fontSize: 'var(--text-xs)' }}>{c.gstin || '—'}</td>
                    <td>{c.phone || '—'}</td>
                    <td>{c.billingAddress?.city || '—'}</td>
                    <td>{c.billingAddress?.state || '—'}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
                        <Link to={`/invoices?customer=${c._id}`} className="btn btn-ghost btn-sm">
                          <FileText size={14} />
                        </Link>
                        <button className="btn btn-ghost btn-sm" onClick={() => openEdit(c)}><Edit size={14} /></button>
                        <button className="btn btn-ghost btn-sm" style={{ color: 'var(--color-error)' }}
                          onClick={() => setDeleteId(c._id!)}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add/Edit Modal */}
      {showModal && (
        <div className="modal-overlay">
          <div className="modal modal-lg">
            <div className="modal-header">
              <h3 className="modal-title">{editing ? `Edit ${meta.singular}` : `Add ${meta.singular}`}</h3>
              <button className="btn btn-ghost btn-icon" onClick={() => setShowModal(false)}>✕</button>
            </div>
            <div className="modal-body" style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
              <div className="form-grid form-grid-2">
                <div className="form-group">
                  <label className="form-label">Name <span className="required">*</span></label>
                  <input className="form-input" value={form.name} onChange={e => setField('name', e.target.value)} placeholder="Business or person name" />
                </div>
                <div className="form-group">
                  <label className="form-label">Customer Type</label>
                  <select
                    id="customer-type-select"
                    className="form-select"
                    value={form.customerType || 'Customer'}
                    onChange={e => setField('customerType', e.target.value as CustomerType)}
                  >
                    {CUSTOMER_TYPES.map(type => (
                      <option key={type} value={type}>{type}</option>
                    ))}
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Branch / Location</label>
                  <input className="form-input" value={form.branch || ''} onChange={e => setField('branch', e.target.value)} placeholder="e.g. Podanur, Kuniyamuthur" />
                </div>
                <div className="form-group">
                  <label className="form-label">GSTIN</label>
                  <input className="form-input" value={form.gstin || ''} onChange={e => setField('gstin', e.target.value.toUpperCase())} placeholder="22AAAAA0000A1Z5" maxLength={15} />
                </div>
                <div className="form-group">
                  <label className="form-label">Phone</label>
                  <input className="form-input" value={form.phone || ''} onChange={e => setField('phone', e.target.value)} placeholder="9876543210" />
                </div>
                <div className="form-group">
                  <label className="form-label">Email</label>
                  <input type="email" className="form-input" value={form.email || ''} onChange={e => setField('email', e.target.value)} placeholder="customer@email.com" />
                </div>
                <div className="form-group">
                  <label className="form-label">Selling Price (₹)</label>
                  <input
                    type="number"
                    min={0}
                    step={0.01}
                    className="form-input"
                    value={form.sellingPrice ?? ''}
                    onChange={e => {
                      const val = e.target.value;
                      setForm(f => ({ ...f, sellingPrice: val === '' ? null : parseFloat(val) }));
                    }}
                    placeholder="e.g. 90, 54, 75 (optional)"
                  />
                </div>
              </div>

              <div>
                <label className="form-label" style={{ marginBottom: 'var(--space-2)', display: 'block' }}>Billing Address (Optional)</label>
                <div className="form-grid form-grid-2" style={{ gap: 'var(--space-3)' }}>
                  <div className="form-group" style={{ gridColumn: '1/-1' }}>
                    <input className="form-input" value={form.billingAddress.line1} onChange={e => setBillingField('line1', e.target.value)} placeholder="Address Line 1 (optional)" />
                  </div>
                  <div className="form-group" style={{ gridColumn: '1/-1' }}>
                    <input className="form-input" value={form.billingAddress.line2 || ''} onChange={e => setBillingField('line2', e.target.value)} placeholder="Address Line 2 (optional)" />
                  </div>
                  <div className="form-group">
                    <input className="form-input" value={form.billingAddress.city} onChange={e => setBillingField('city', e.target.value)} placeholder="City (optional)" />
                  </div>
                  <div className="form-group">
                    <input className="form-input" value={form.billingAddress.pincode} onChange={e => setBillingField('pincode', e.target.value)} placeholder="Pincode (optional)" maxLength={6} />
                  </div>
                  <div className="form-group">
                    <select className="form-select" value={form.billingAddress.state} onChange={e => handleStateChange(e.target.value)}>
                      {INDIAN_STATES.map(s => <option key={s}>{s}</option>)}
                    </select>
                  </div>
                  <div className="form-group">
                    <input className="form-input" value={form.billingAddress.stateCode} readOnly placeholder="State Code" style={{ opacity: 0.7 }} />
                  </div>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setShowModal(false)}>Cancel</button>
              <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving...' : editing ? 'Update' : `Add ${meta.singular}`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirm */}
      {deleteId && (
        <div className="modal-overlay">
          <div className="modal">
            <div className="modal-header">
              <h3 className="modal-title">Delete {meta.singular}</h3>
              <button className="btn btn-ghost btn-icon" onClick={() => setDeleteId(null)}>✕</button>
            </div>
            <div className="modal-body">
              <p style={{ color: 'var(--color-text-secondary)' }}>Are you sure? This will not delete existing invoices for this customer.</p>
            </div>
            <div className="modal-footer">
              <button className="btn btn-secondary" onClick={() => setDeleteId(null)}>Cancel</button>
              <button className="btn btn-danger" onClick={handleDelete}>Delete</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Customers;
