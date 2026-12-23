-- One rounding per posted loss: the VND value is computed once from the stored quantity and unit cost.
ALTER TABLE inventory_losses
  ADD COLUMN loss_vnd bigint GENERATED ALWAYS AS (round(quantity * unit_cost_vnd)::bigint) STORED;
