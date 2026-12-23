-- Where a refund is to be sent: given by the customer (COD orders have no source account).
ALTER TABLE refund_requests
  ADD COLUMN beneficiary_bank text,
  ADD COLUMN beneficiary_account text,
  ADD COLUMN beneficiary_name text;

-- A customer's deletion request anonymises the account; orders and trace records stay.
ALTER TABLE users ADD COLUMN deleted_at timestamptz;
