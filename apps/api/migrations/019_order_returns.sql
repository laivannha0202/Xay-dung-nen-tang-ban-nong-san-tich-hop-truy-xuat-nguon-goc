CREATE TABLE order_returns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  allocation_id uuid NOT NULL REFERENCES order_line_allocations(id) ON DELETE CASCADE,
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  request_key text NOT NULL,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'QUARANTINED' CHECK (status IN ('QUARANTINED','DISPOSED')),
  received_by uuid NOT NULL REFERENCES users(id),
  received_at timestamptz NOT NULL DEFAULT now(),
  disposed_by uuid REFERENCES users(id),
  disposed_at timestamptz,
  disposal_reason text,
  UNIQUE (order_id, request_key),
  CHECK ((status='DISPOSED') = (disposed_at IS NOT NULL AND disposed_by IS NOT NULL AND disposal_reason IS NOT NULL))
);
CREATE INDEX order_returns_allocation_idx ON order_returns (allocation_id);
