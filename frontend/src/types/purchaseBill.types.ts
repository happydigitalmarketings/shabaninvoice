export const PURCHASE_CATEGORIES = [
  'Raw Materials',
  'Packaging',
  'Spices & Ingredients',
  'Machinery & Equipment',
  'Utilities & Fuel',
  'Transport & Logistics',
  'Other',
] as const;

export type PurchaseCategory = (typeof PURCHASE_CATEGORIES)[number];

export interface PurchaseBill {
  _id?: string;
  billNumber: string;
  billDate: string;
  vendorName: string;
  vendorGstin?: string;
  vendorPhone?: string;
  category?: string;
  taxableAmount: number;
  gstAmount: number;
  grandTotal: number;
  amountPaid: number;
  balanceDue: number;
  paymentStatus: 'unpaid' | 'partial' | 'paid';
  notes?: string;
  pdfAttachment?: {
    originalName: string;
    filename: string;
    url: string;
    size: number;
    uploadedAt: string;
  };
  createdAt?: string;
  updatedAt?: string;
}

export interface PurchaseBillSummary {
  totalAmount: number;
  totalPaid: number;
  totalBalance: number;
  totalGst: number;
}
