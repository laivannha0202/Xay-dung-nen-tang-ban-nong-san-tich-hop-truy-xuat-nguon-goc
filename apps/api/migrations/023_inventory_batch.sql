-- Catalog and checkout look up a batch across warehouses; the PK starts with warehouse_id.
CREATE INDEX inventory_batch_idx ON inventory (batch_id);
