const CUSTOMER_TYPES = [
  'Customer',
  'Store',
  'Reseller (Wholesale / Distributor)',
];

function normalizeCustomerType(value) {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (CUSTOMER_TYPES.includes(trimmed)) {
      return trimmed;
    }
  }
  return 'Customer';
}

module.exports = {
  CUSTOMER_TYPES,
  normalizeCustomerType,
};
