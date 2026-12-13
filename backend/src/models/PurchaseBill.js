const mongoose = require('mongoose');

const purchaseBillSchema = new mongoose.Schema(
  {
    billNumber:    { type: String, required: true, trim: true },
    billDate:      { type: String, required: true },
    vendorName:    { type: String, required: true, trim: true },
    vendorGstin:   { type: String, trim: true },
    vendorPhone:   { type: String, trim: true },
    category:      { type: String, trim: true, default: 'Raw Materials' },
    taxableAmount: { type: Number, default: 0, min: 0 },
    gstAmount:     { type: Number, default: 0, min: 0 },
    grandTotal:    { type: Number, required: true, min: 0 },
    amountPaid:    { type: Number, default: 0, min: 0 },
    balanceDue:    { type: Number, default: 0, min: 0 },
    paymentStatus: { type: String, enum: ['unpaid', 'partial', 'paid'], default: 'unpaid' },
    notes:         { type: String, trim: true },
    pdfAttachment: {
      type: new mongoose.Schema(
        {
          originalName: { type: String },
          filename:     { type: String },
          url:          { type: String },
          gridFsId:     { type: mongoose.Schema.Types.ObjectId },
          size:         { type: Number },
          uploadedAt:   { type: Date },
        },
        { _id: false }
      ),
      default: undefined,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model('PurchaseBill', purchaseBillSchema);
