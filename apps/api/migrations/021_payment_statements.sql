CREATE TABLE payment_statement_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('BANK_TRANSFER','COD','REFUND')),
  target text NOT NULL,
  amount_vnd bigint NOT NULL CHECK (amount_vnd > 0),
  occurred_at timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('MATCHED','REVIEW')),
  detail text NOT NULL,
  order_id uuid REFERENCES orders(id),
  refund_id uuid REFERENCES refund_requests(id),
  imported_by uuid NOT NULL REFERENCES users(id),
  imported_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX payment_statement_status_idx ON payment_statement_entries(status, imported_at DESC);
