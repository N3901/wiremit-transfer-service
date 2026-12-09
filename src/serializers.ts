import { formatCents } from './domain/money.js';
import type { CustomerRow, RecipientRow, TransferRow } from './types.js';

export function maskAccountNumber(accountNumber: string): string {
  const visible = accountNumber.slice(-4);
  return `${'*'.repeat(Math.max(0, accountNumber.length - visible.length))}${visible}`;
}

export function serializeCustomer(row: CustomerRow) {
  const balanceCents = row.balance_cents ?? 0;

  return {
    id: row.id,
    name: row.name,
    email: row.email,
    wallet: {
      currency: row.currency ?? 'USD',
      balance: formatCents(balanceCents),
      balanceCents,
    },
    createdAt: row.created_at.toISOString(),
  };
}

export function serializeRecipient(row: RecipientRow) {
  return {
    id: row.id,
    customerId: row.customer_id,
    name: row.name,
    bankName: row.bank_name,
    accountNumberMasked: maskAccountNumber(row.account_number),
    createdAt: row.created_at.toISOString(),
  };
}

export function serializeTransfer(row: TransferRow) {
  return {
    id: row.id,
    reference: row.reference,
    status: row.status,
    currency: row.currency,
    amount: formatCents(row.amount_cents),
    amountCents: row.amount_cents,
    fee: formatCents(row.fee_cents),
    feeCents: row.fee_cents,
    total: formatCents(row.total_cents),
    totalCents: row.total_cents,
    customerId: row.customer_id,
    recipientId: row.recipient_id,
    recipient:
      row.recipient_name != null && row.recipient_account_number != null
        ? {
            id: row.recipient_id,
            name: row.recipient_name,
            bankName: row.recipient_bank_name ?? '',
            accountNumberMasked: maskAccountNumber(row.recipient_account_number),
          }
        : null,
    createdAt: row.created_at.toISOString(),
  };
}
