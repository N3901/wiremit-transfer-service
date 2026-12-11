export interface CustomerRow {
  id: string;
  name: string;
  email: string;
  created_at: Date;
  currency?: string;
  balance_cents?: number;
  wallet_updated_at?: Date;
}

export interface RecipientRow {
  id: string;
  customer_id: string;
  name: string;
  account_number: string;
  bank_name: string;
  created_at: Date;
}

export type TransferStatus = 'PENDING' | 'PAID' | 'FAILED' | 'CANCELLED';

export interface TransferRow {
  id: string;
  reference: string;
  customer_id: string;
  recipient_id: string;
  amount_cents: number;
  fee_cents: number;
  total_cents: number;
  currency: string;
  status: TransferStatus;
  idempotency_key: string | null;
  created_at: Date;
  recipient_name?: string | null;
  recipient_bank_name?: string | null;
  recipient_account_number?: string | null;
}
