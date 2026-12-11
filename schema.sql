-- Wiremit transfer service - database schema
-- PostgreSQL 16+
--
-- Load with:  psql "$DATABASE_URL" -f schema.sql
--
-- Three core tables: customers, recipients (each belongs to one customer) and
-- transfers. Money is stored as integer cents to avoid floating-point errors.
-- `wallets` is an optional extra used by the demo web page; nothing in the
-- transfer API depends on it.

CREATE TABLE IF NOT EXISTS customers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  email TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS recipients (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  account_number TEXT NOT NULL CHECK (length(account_number) BETWEEN 4 AND 34),
  bank_name TEXT NOT NULL CHECK (length(trim(bank_name)) > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (customer_id, account_number, bank_name),
  -- Composite key used by the transfers foreign key below.
  UNIQUE (id, customer_id)
);

CREATE INDEX IF NOT EXISTS recipients_customer_id_idx ON recipients (customer_id);

CREATE TABLE IF NOT EXISTS transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES customers (id),
  recipient_id UUID NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents BETWEEN 1000 AND 100000),
  fee_cents INTEGER NOT NULL CHECK (fee_cents >= 200),
  total_cents INTEGER NOT NULL CHECK (total_cents = amount_cents + fee_cents),
  currency CHAR(3) NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  status TEXT NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'PAID', 'FAILED', 'CANCELLED')),
  idempotency_key TEXT CHECK (
    idempotency_key IS NULL OR length(idempotency_key) BETWEEN 1 AND 255
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (customer_id, idempotency_key),
  -- A transfer can only reference a recipient owned by the same customer.
  CONSTRAINT transfers_recipient_ownership_fk
    FOREIGN KEY (recipient_id, customer_id)
    REFERENCES recipients (id, customer_id)
);

CREATE INDEX IF NOT EXISTS transfers_customer_created_idx
  ON transfers (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS transfers_recipient_id_idx ON transfers (recipient_id);
CREATE INDEX IF NOT EXISTS transfers_status_created_idx
  ON transfers (status, created_at);

-- Optional demo balance. Not required by the brief and not used to gate
-- transfers; it only lets the demo page show an available balance.
CREATE TABLE IF NOT EXISTS wallets (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL UNIQUE REFERENCES customers (id) ON DELETE CASCADE,
  currency CHAR(3) NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
  balance_cents INTEGER NOT NULL DEFAULT 0 CHECK (balance_cents >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
