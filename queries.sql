-- Wiremit transfer service - assessment queries
-- Run after schema.sql and sample_data.sql:
--   psql "$DATABASE_URL" -f queries.sql
--
-- Money is stored in integer cents; divide by 100.0 for a USD display value.

-- ---------------------------------------------------------------------------
-- (a) PENDING transfers older than 1 hour, with customer and recipient names.
-- ---------------------------------------------------------------------------
SELECT
  t.id,
  t.reference,
  c.name AS customer_name,
  r.name AS recipient_name,
  t.amount_cents / 100.0 AS amount_usd,
  t.created_at,
  now() - t.created_at AS pending_for
FROM transfers t
JOIN customers c ON c.id = t.customer_id
JOIN recipients r ON r.id = t.recipient_id
WHERE t.status = 'PENDING'
  AND t.created_at < now() - INTERVAL '1 hour'
ORDER BY t.created_at ASC;

-- ---------------------------------------------------------------------------
-- (b) Total amount and total fees per customer for the current month,
--     highest total first. Every customer is listed, including zero rows.
-- ---------------------------------------------------------------------------
SELECT
  c.id,
  c.name AS customer_name,
  COALESCE(SUM(t.amount_cents), 0) AS total_amount_cents,
  COALESCE(SUM(t.fee_cents), 0) AS total_fee_cents,
  COALESCE(SUM(t.amount_cents), 0) / 100.0 AS total_amount_usd,
  COALESCE(SUM(t.fee_cents), 0) / 100.0 AS total_fees_usd
FROM customers c
LEFT JOIN transfers t
  ON t.customer_id = c.id
 AND t.created_at >= date_trunc('month', now())
 AND t.created_at < date_trunc('month', now()) + INTERVAL '1 month'
GROUP BY c.id, c.name
ORDER BY total_amount_cents DESC, c.name ASC;

-- ---------------------------------------------------------------------------
-- (c) Customers who have never sent a transfer.
-- ---------------------------------------------------------------------------
SELECT c.id, c.name, c.email, c.created_at
FROM customers c
WHERE NOT EXISTS (
  SELECT 1 FROM transfers t WHERE t.customer_id = c.id
)
ORDER BY c.created_at ASC;
