import axiosClient from './axiosClient';

export const purchaseBillsApi = {
  getAll: (params?: {
    search?: string;
    paymentStatus?: string;
    category?: string;
    from?: string;
    to?: string;
  }) => axiosClient.get('/purchase-bills', { params }),

  create: (data: FormData | Record<string, unknown>) =>
    data instanceof FormData
      ? axiosClient.post('/purchase-bills', data, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
      : axiosClient.post('/purchase-bills', data),

  update: (id: string, data: Record<string, unknown>) =>
    axiosClient.put(`/purchase-bills/${id}`, data),

  setPaymentStatus: (id: string, paymentStatus: 'paid' | 'unpaid') =>
    axiosClient.patch(`/purchase-bills/${id}/payment-status`, { paymentStatus }),

  uploadPdf: (id: string, file: File) => {
    const formData = new FormData();
    formData.append('pdf', file);
    return axiosClient.post(`/purchase-bills/${id}/upload-pdf`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
  },

  delete: (id: string) => axiosClient.delete(`/purchase-bills/${id}`),
};
