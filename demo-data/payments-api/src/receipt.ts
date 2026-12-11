export function receiptFor(amount: number): string {
  return `receipt-${Math.round(amount)}`;
}
