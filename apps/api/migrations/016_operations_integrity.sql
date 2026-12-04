-- Existing documents can predate the introduction of the counters.
INSERT INTO code_sequences (kind, year, last_value)
SELECT kind, year, MAX(val)
FROM (
  SELECT 'order' AS kind, substring(code FROM 5 FOR 4)::int AS year, substring(code FROM 10)::int AS val
  FROM orders WHERE code ~ '^AGM-[0-9]{4}-[0-9]+$'
  UNION ALL
  SELECT 'complaint', substring(code FROM 4 FOR 4)::int, substring(code FROM 9)::int
  FROM complaints WHERE code ~ '^KN-[0-9]{4}-[0-9]+$'
) codes
GROUP BY kind, year
ON CONFLICT (kind, year) DO UPDATE SET last_value=GREATEST(code_sequences.last_value, EXCLUDED.last_value);

CREATE FUNCTION preserve_recalled_batch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.safety_status = 'RECALLED' AND NEW.safety_status <> 'RECALLED' THEN
    RAISE check_violation USING MESSAGE = 'A recalled batch cannot leave RECALLED status';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER batches_preserve_recalled
  BEFORE UPDATE OF safety_status ON batches
  FOR EACH ROW EXECUTE FUNCTION preserve_recalled_batch();

CREATE UNIQUE INDEX stock_receipts_request_key
  ON stock_movements (batch_id, source_id) WHERE type='IN' AND source_type='RECEIPT' AND source_id IS NOT NULL;

ALTER TABLE qr_codes DROP CONSTRAINT qr_codes_batch_id_key;
ALTER TABLE qr_codes DROP CONSTRAINT qr_codes_status_check;
ALTER TABLE qr_codes ADD CONSTRAINT qr_codes_status_check CHECK (status IN ('ACTIVE','REPLACED','REVOKED'));
ALTER TABLE qr_codes ADD COLUMN created_by uuid REFERENCES users(id);
ALTER TABLE qr_codes ADD COLUMN replaced_at timestamptz;
CREATE UNIQUE INDEX qr_codes_active_batch ON qr_codes (batch_id) WHERE status='ACTIVE';
CREATE INDEX qr_codes_batch_history ON qr_codes (batch_id, created_at DESC);
