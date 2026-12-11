export type PaymentResponse = {
  receiptId: string;
  currency: string;
  status: 'accepted' | 'declined';
};
