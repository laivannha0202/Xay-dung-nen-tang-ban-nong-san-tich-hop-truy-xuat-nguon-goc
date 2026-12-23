-- Account-scoped favourites and recently viewed products. Ids only: the API decides today's
-- price, stock and whether the product still exists. A guest keeps the same lists on the
-- device; on login they are merged here once (POST /me/memory/merge).
CREATE TABLE IF NOT EXISTS customer_favourites (
  customer_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  saved_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (customer_id, product_id)
);
CREATE INDEX IF NOT EXISTS customer_favourites_recent_idx
  ON customer_favourites (customer_id, saved_at DESC);

CREATE TABLE IF NOT EXISTS customer_recently_viewed (
  customer_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  viewed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (customer_id, product_id)
);
CREATE INDEX IF NOT EXISTS customer_recently_viewed_recent_idx
  ON customer_recently_viewed (customer_id, viewed_at DESC);
