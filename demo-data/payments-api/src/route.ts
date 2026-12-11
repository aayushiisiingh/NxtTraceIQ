import type { PaymentResponse } from './contract';
import { receiptFor } from './receipt';

export function submitPayment(amount: number): PaymentResponse {
  return { receiptId: receiptFor(amount), currency: 'USD', status: 'accepted' };
}
