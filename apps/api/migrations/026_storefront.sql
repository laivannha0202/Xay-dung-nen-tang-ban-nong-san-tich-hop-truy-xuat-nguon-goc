-- Storefront money breakdown: goods before batch markdown, and the batch markdown itself.
--
-- After this migration on orders:
--   gross_subtotal_vnd   goods at list price (qty x unit price, before any batch markdown)
--   batch_discount_vnd   sum of per-batch markdowns
--   subtotal_vnd         goods after batch markdown (voucher eligibility basis)  = gross - batch
--   discount_vnd         voucher only
--   total_vnd            subtotal_vnd - discount_vnd + ship_fee_vnd               (unchanged rule)
--
-- Before this migration the batch markdown was visible only through order_line_allocations.
-- Legacy rows are reconstructed from their allocations.
-- REPLACED allocations are excluded: their markdown moved to the replacement row.

ALTER TABLE orders
  -- bigint: list price before a deep markdown can exceed int even when the int subtotal fits.
  ADD COLUMN gross_subtotal_vnd bigint NOT NULL DEFAULT 0 CHECK (gross_subtotal_vnd >= 0),
  ADD COLUMN batch_discount_vnd bigint NOT NULL DEFAULT 0 CHECK (batch_discount_vnd >= 0);

WITH batch AS (
  SELECT ol.order_id,
         COALESCE(SUM(a.discount_vnd) FILTER (WHERE a.status <> 'REPLACED'), 0) AS d
    FROM order_lines ol
    JOIN order_line_allocations a ON a.order_line_id = ol.id
   GROUP BY ol.order_id
)
UPDATE orders o
   SET batch_discount_vnd = b.d,
       gross_subtotal_vnd = o.subtotal_vnd + b.d
  FROM batch b
 WHERE b.order_id = o.id;

UPDATE orders
   SET gross_subtotal_vnd = subtotal_vnd
 WHERE gross_subtotal_vnd = 0 AND subtotal_vnd > 0;
