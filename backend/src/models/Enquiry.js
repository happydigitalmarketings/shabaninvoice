const mongoose = require('mongoose');

const ENQUIRY_STATUSES = [
  'new',
  'follow_up',
  'converted',
  'not_interested',
  'contacted',
  'closed',
];

const enquirySchema = new mongoose.Schema(
  {
    name:        { type: String, required: true, trim: true },
    phone:       { type: String, required: true, trim: true },
    city:        { type: String, trim: true, default: '' },
    product:     { type: String, trim: true, default: '' },
    notes:       { type: String, trim: true, default: '' },
    source:      { type: String, trim: true, default: 'Manual' },
    status:      { type: String, enum: ENQUIRY_STATUSES, default: 'new' },
    enquiryDate: { type: String, trim: true, default: '' },
    importBatch: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

enquirySchema.index({ name: 1 });
enquirySchema.index({ phone: 1 });
enquirySchema.index({ city: 1 });
enquirySchema.index({ createdAt: -1 });

module.exports = mongoose.model('Enquiry', enquirySchema);
module.exports.ENQUIRY_STATUSES = ENQUIRY_STATUSES;
