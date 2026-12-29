export const ENQUIRY_STATUSES = [
  'new',
  'follow_up',
  'converted',
  'not_interested',
] as const;

export type EnquiryStatus = (typeof ENQUIRY_STATUSES)[number] | 'contacted' | 'closed';

export interface Enquiry {
  _id?: string;
  name: string;
  phone: string;
  city: string;
  product?: string;
  notes?: string;
  source?: string;
  status: EnquiryStatus;
  enquiryDate?: string;
  importBatch?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface EnquirySummary {
  total: number;
  new: number;
  contacted: number;
  converted: number;
  closed: number;
}

export interface EnquiryImportRow {
  name: string;
  phone: string;
  city: string;
  enquiryDate?: string;
  product?: string;
  notes?: string;
  source?: string;
}

export interface EnquiryImportResult {
  imported: number;
  skippedDuplicate: number;
  skippedInvalid: number;
  totalReceived: number;
}
