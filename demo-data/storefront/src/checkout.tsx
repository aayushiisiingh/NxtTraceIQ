import type { PaymentResponse } from '@nxtdemo/payments';
import { formatReceipt } from './receipt';

export function Checkout({ payment }: { payment: PaymentResponse }) {
  return <output>{formatReceipt(payment.receiptId)}</output>;
}
