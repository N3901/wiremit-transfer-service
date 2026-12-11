-- Bring databases created with the earlier status vocabulary up to the
-- lifecycle required by the brief: PENDING, PAID, FAILED, CANCELLED.

-- Drop the old check first so the data migration below can write new values.
ALTER TABLE transfers DROP CONSTRAINT IF EXISTS transfers_status_check;

UPDATE transfers SET status = 'PAID' WHERE status = 'completed';
UPDATE transfers SET status = 'FAILED' WHERE status = 'failed';

ALTER TABLE transfers ALTER COLUMN status SET DEFAULT 'PENDING';

ALTER TABLE transfers ADD CONSTRAINT transfers_status_check
  CHECK (status IN ('PENDING', 'PAID', 'FAILED', 'CANCELLED'));
