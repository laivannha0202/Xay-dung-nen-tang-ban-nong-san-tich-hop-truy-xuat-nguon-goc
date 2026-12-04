ALTER TABLE refund_requests ADD COLUMN reference text;
CREATE UNIQUE INDEX refund_reference_unique ON refund_requests (reference) WHERE reference IS NOT NULL;

ALTER TABLE orders ADD COLUMN cancelled_at timestamptz;
UPDATE orders o SET cancelled_at=(
  SELECT MAX(a.created_at) FROM audit_logs a
  WHERE a.entity_type='order' AND a.entity_id=o.id::text AND a.action='order.cancelled'
) WHERE o.status='CANCELLED';

CREATE TABLE late_bank_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id),
  amount_vnd int NOT NULL CHECK (amount_vnd > 0),
  reference text NOT NULL UNIQUE CHECK (length(btrim(reference)) > 0),
  reason text NOT NULL,
  received_at timestamptz NOT NULL,
  recorded_by uuid NOT NULL REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  refunded_at timestamptz,
  refund_reference text UNIQUE,
  refunded_by uuid REFERENCES users(id),
  CHECK ((refunded_at IS NULL AND refund_reference IS NULL AND refunded_by IS NULL)
      OR (refunded_at IS NOT NULL AND refund_reference IS NOT NULL AND refunded_by IS NOT NULL))
);
CREATE INDEX late_bank_transfers_order ON late_bank_transfers(order_id, received_at DESC);
