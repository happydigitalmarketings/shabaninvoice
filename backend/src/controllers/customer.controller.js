const Customer = require('../models/Customer');
const Invoice = require('../models/Invoice');
const { normalizeCustomerType } = require('../constants/customerTypes');

const normalizeSellingPrice = (value) => {
  if (value === '' || value === null || value === undefined) return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) {
    throw new Error('Selling price must be a non-negative number');
  }
  return num;
};

// GET /api/customers
const getAll = async (req, res) => {
  try {
    const { search, customerType } = req.query;
    const conditions = [];

    if (search) {
      conditions.push({
        $or: [
          { name: new RegExp(search, 'i') },
          { phone: new RegExp(search, 'i') },
          { email: new RegExp(search, 'i') },
          { gstin: new RegExp(search, 'i') },
        ],
      });
    }

    if (customerType) {
      if (customerType === 'Customer') {
        conditions.push({
          $or: [
            { customerType: 'Customer' },
            { customerType: { $exists: false } },
            { customerType: null },
            { customerType: '' },
          ],
        });
      } else {
        conditions.push({ customerType });
      }
    }

    const query = conditions.length > 1 ? { $and: conditions } : (conditions[0] || {});
    const customers = await Customer.find(query).sort({ createdAt: -1 });
    res.json(customers);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// GET /api/customers/:id
const getById = async (req, res) => {
  try {
    const customer = await Customer.findById(req.params.id);
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    res.json(customer);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// GET /api/customers/:id/invoices
const getInvoices = async (req, res) => {
  try {
    const Invoice = require('../models/Invoice');
    const invoices = await Invoice.find({ customerId: req.params.id }).sort({ createdAt: -1 });
    res.json(invoices);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// POST /api/customers
const create = async (req, res) => {
  try {
    const payload = {
      ...req.body,
      customerType: normalizeCustomerType(req.body.customerType),
      sellingPrice: normalizeSellingPrice(req.body.sellingPrice),
    };
    const customer = await Customer.create(payload);
    res.status(201).json(customer);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

// PUT /api/customers/:id
const update = async (req, res) => {
  try {
    const payload = { ...req.body };
    if (payload.customerType !== undefined) {
      payload.customerType = normalizeCustomerType(payload.customerType);
    }
    if (payload.sellingPrice !== undefined) {
      payload.sellingPrice = normalizeSellingPrice(payload.sellingPrice);
    }
    const customer = await Customer.findByIdAndUpdate(req.params.id, payload, { new: true, runValidators: true });
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    if (payload.customerType !== undefined) {
      await Invoice.updateMany(
        { customerId: customer._id },
        { $set: { 'customer.customerType': customer.customerType } }
      );
    }
    res.json(customer);
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
};

// DELETE /api/customers/:id
const remove = async (req, res) => {
  try {
    const customer = await Customer.findByIdAndDelete(req.params.id);
    if (!customer) return res.status(404).json({ message: 'Customer not found' });
    res.json({ message: 'Customer deleted' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

module.exports = { getAll, getById, getInvoices, create, update, remove };
