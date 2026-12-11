-- Wiremit transfer service - sample data
-- Load after schema.sql:  psql "$DATABASE_URL" -f sample_data.sql
--
-- 4 customers, 4 recipients and 12 transfers with a mix of statuses and dates.
-- Inserts are idempotent, so the file is safe to run more than once.
-- `Dana Kim` has no transfers on purpose, to demonstrate query (c).

-- ---------------------------------------------------------------------------
-- Customers
-- ---------------------------------------------------------------------------
INSERT INTO customers (id, name, email) VALUES
  ('c0000000-0000-4000-8000-000000000001', 'Alice Mwangi',  'alice@example.com'),
  ('c0000000-0000-4000-8000-000000000002', 'Ben Carter',    'ben@example.com'),
  ('c0000000-0000-4000-8000-000000000003', 'Chidi Okafor',  'chidi@example.com'),
  ('c0000000-0000-4000-8000-000000000004', 'Dana Kim',      'dana@example.com')
ON CONFLICT (id) DO NOTHING;

-- Demo balances for the extra wallet table (not required by the brief).
INSERT INTO wallets (customer_id, currency, balance_cents) VALUES
  ('c0000000-0000-4000-8000-000000000001', 'USD', 250000),
  ('c0000000-0000-4000-8000-000000000002', 'USD', 175000),
  ('c0000000-0000-4000-8000-000000000003', 'USD', 90000),
  ('c0000000-0000-4000-8000-000000000004', 'USD', 50000)
ON CONFLICT (customer_id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Recipients (4 total; each belongs to exactly one customer)
-- ---------------------------------------------------------------------------
INSERT INTO recipients (id, customer_id, name, account_number, bank_name) VALUES
  ('d0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
   'Grace Wanjiru', '111122223333', 'Equity Bank'),
  ('d0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000001',
   'Tom Lee',       '444455556666', 'Horizon Bank'),
  ('d0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000002',
   'Sara Patel',    '777788889999', 'North Star Credit Union'),
  ('d0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000003',
   'Musa Ibrahim',  '123412341234', 'First National')
ON CONFLICT (id) DO NOTHING;

-- ---------------------------------------------------------------------------
-- Transfers (12: 4 PENDING, 4 PAID, 2 FAILED, 2 CANCELLED)
-- Fees follow 3% with a USD 2.00 minimum; total = amount + fee.
-- ---------------------------------------------------------------------------
INSERT INTO transfers
  (id, reference, customer_id, recipient_id, amount_cents, fee_cents, total_cents,
   currency, status, created_at)
VALUES
  -- Alice
  ('e0000000-0000-4000-8000-000000000001', 'WMT-SAMPLE00000001',
   'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
   10000, 300, 10300, 'USD', 'PAID',      now() - INTERVAL '15 days'),
  ('e0000000-0000-4000-8000-000000000002', 'WMT-SAMPLE00000002',
   'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002',
   5000, 200, 5200, 'USD', 'PAID',        now() - INTERVAL '10 days'),
  ('e0000000-0000-4000-8000-000000000003', 'WMT-SAMPLE00000003',
   'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
   6667, 200, 6867, 'USD', 'FAILED',      now() - INTERVAL '5 days'),
  ('e0000000-0000-4000-8000-000000000004', 'WMT-SAMPLE00000004',
   'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000002',
   100000, 3000, 103000, 'USD', 'PENDING', now() - INTERVAL '2 hours'),
  ('e0000000-0000-4000-8000-000000000005', 'WMT-SAMPLE00000005',
   'c0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
   1000, 200, 1200, 'USD', 'CANCELLED',    now() - INTERVAL '1 day'),

  -- Ben
  ('e0000000-0000-4000-8000-000000000006', 'WMT-SAMPLE00000006',
   'c0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000003',
   20000, 600, 20600, 'USD', 'PENDING',    now() - INTERVAL '3 hours'),
  ('e0000000-0000-4000-8000-000000000007', 'WMT-SAMPLE00000007',
   'c0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000003',
   50000, 1500, 51500, 'USD', 'PAID',      now() - INTERVAL '20 days'),
  ('e0000000-0000-4000-8000-000000000008', 'WMT-SAMPLE00000008',
   'c0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000003',
   12000, 360, 12360, 'USD', 'CANCELLED',  now() - INTERVAL '3 days'),
  ('e0000000-0000-4000-8000-000000000009', 'WMT-SAMPLE00000009',
   'c0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000003',
   8000, 240, 8240, 'USD', 'FAILED',       now() - INTERVAL '7 days'),

  -- Chidi
  ('e0000000-0000-4000-8000-000000000010', 'WMT-SAMPLE00000010',
   'c0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000004',
   30000, 900, 30900, 'USD', 'PAID',       now() - INTERVAL '12 days'),
  ('e0000000-0000-4000-8000-000000000011', 'WMT-SAMPLE00000011',
   'c0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000004',
   7500, 225, 7725, 'USD', 'PENDING',      now() - INTERVAL '10 minutes'),
  ('e0000000-0000-4000-8000-000000000012', 'WMT-SAMPLE00000012',
   'c0000000-0000-4000-8000-000000000003', 'd0000000-0000-4000-8000-000000000004',
   1000, 200, 1200, 'USD', 'PAID',         now() - INTERVAL '2 days')
ON CONFLICT (id) DO NOTHING;
