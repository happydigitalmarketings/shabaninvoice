import axiosClient from './axiosClient';
import type {
  Enquiry,
  EnquiryImportRow,
  EnquiryStatus,
} from '../types/enquiry.types';

export const enquiriesApi = {
  getAll: (params?: {
    search?: string;
    city?: string;
    status?: string;
    from?: string;
    to?: string;
  }) => axiosClient.get('/enquiries', { params }),

  create: (data: Omit<Enquiry, '_id' | 'createdAt' | 'updatedAt'>) =>
    axiosClient.post('/enquiries', data),

  bulkImport: (payload: {
    rows: EnquiryImportRow[];
    fileName?: string;
    skipDuplicates?: boolean;
  }) => axiosClient.post('/enquiries/import', payload),

  update: (id: string, data: Partial<Enquiry>) =>
    axiosClient.put(`/enquiries/${id}`, data),

  updateStatus: (id: string, status: EnquiryStatus) =>
    axiosClient.patch(`/enquiries/${id}/status`, { status }),

  delete: (id: string) => axiosClient.delete(`/enquiries/${id}`),

  clearAll: () => axiosClient.delete('/enquiries'),
};
