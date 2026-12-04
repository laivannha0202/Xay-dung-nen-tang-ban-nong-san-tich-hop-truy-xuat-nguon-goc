CREATE TABLE warehouse_transfers (
  id uuid PRIMARY KEY,
  batch_id uuid NOT NULL REFERENCES batches(id),
  from_warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  to_warehouse_id uuid NOT NULL REFERENCES warehouses(id),
  quantity numeric(12,3) NOT NULL CHECK (quantity > 0),
  reason text NOT NULL,
  actor_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_warehouse_id <> to_warehouse_id)
);

ALTER TABLE inventory ADD COLUMN on_hand_revision bigint NOT NULL DEFAULT 0;
CREATE FUNCTION advance_inventory_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.on_hand_revision := OLD.on_hand_revision + 1;
  RETURN NEW;
END;
$$;
CREATE TRIGGER inventory_on_hand_revision BEFORE UPDATE OF on_hand_qty ON inventory
  FOR EACH ROW WHEN (OLD.on_hand_qty IS DISTINCT FROM NEW.on_hand_qty)
  EXECUTE FUNCTION advance_inventory_revision();

CREATE TABLE stock_counts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL,
  warehouse_id uuid NOT NULL,
  on_hand_snapshot numeric(12,3) NOT NULL CHECK (on_hand_snapshot >= 0),
  counted_qty numeric(12,3) NOT NULL CHECK (counted_qty >= 0),
  on_hand_revision bigint NOT NULL,
  reason text NOT NULL,
  actor_id uuid NOT NULL REFERENCES users(id),
  counted_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid REFERENCES users(id),
  approved_at timestamptz,
  FOREIGN KEY (warehouse_id, batch_id) REFERENCES inventory(warehouse_id, batch_id),
  CHECK ((approved_at IS NULL) = (approved_by IS NULL))
);
CREATE INDEX stock_counts_recent ON stock_counts (counted_at DESC);
