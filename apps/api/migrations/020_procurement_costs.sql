ALTER TABLE batches ADD COLUMN purchase_unit_cost_vnd bigint CHECK (purchase_unit_cost_vnd >= 0);
ALTER TABLE order_line_allocations ADD COLUMN shipped_unit_cost_vnd bigint CHECK (shipped_unit_cost_vnd >= 0);

CREATE TABLE purchase_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id),
  code text NOT NULL UNIQUE,
  due_date date NOT NULL,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','OPEN','CLOSED','CANCELLED')),
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE purchase_order_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id uuid NOT NULL REFERENCES purchase_orders(id),
  product_id uuid NOT NULL REFERENCES products(id),
  ordered_qty numeric(12,3) NOT NULL CHECK (ordered_qty > 0),
  unit_cost_vnd bigint NOT NULL CHECK (unit_cost_vnd >= 0),
  UNIQUE(purchase_order_id, product_id)
);
CREATE TABLE purchase_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  line_id uuid NOT NULL REFERENCES purchase_order_lines(id),
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  batch_id uuid NOT NULL REFERENCES batches(id),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  amount_vnd bigint NOT NULL CHECK (amount_vnd >= 0),
  request_key uuid NOT NULL UNIQUE,
  received_by uuid NOT NULL REFERENCES users(id),
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchase_receipts_line_idx ON purchase_receipts(line_id);
CREATE TABLE supplier_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purchase_order_id uuid NOT NULL REFERENCES purchase_orders(id),
  amount_vnd bigint NOT NULL CHECK (amount_vnd > 0),
  reference text NOT NULL UNIQUE,
  request_key uuid NOT NULL UNIQUE,
  recorded_by uuid NOT NULL REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE inventory_losses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  batch_id uuid NOT NULL REFERENCES batches(id),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  kind text NOT NULL CHECK (kind IN ('DISPOSAL','SHRINKAGE')),
  reason text NOT NULL,
  unit_cost_vnd bigint CHECK (unit_cost_vnd >= 0),
  request_key uuid NOT NULL UNIQUE,
  recorded_by uuid NOT NULL REFERENCES users(id),
  recorded_at timestamptz NOT NULL DEFAULT now()
);

