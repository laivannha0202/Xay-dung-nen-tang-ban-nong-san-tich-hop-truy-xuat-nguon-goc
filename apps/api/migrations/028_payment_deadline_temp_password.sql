-- The deadline is promised to the shopper when the order is placed, so it is stored with the order:
-- changing the setting later must not shorten it.
ALTER TABLE orders ADD COLUMN pay_before timestamptz;
-- Transfer orders already open get a full day from this upgrade.
UPDATE orders SET pay_before = now() + interval '24 hours'
 WHERE payment_method='BANK_TRANSFER' AND payment_status='UNPAID' AND status IN ('PENDING','CONFIRMED');

-- A staff-issued temporary password works for one sign-in before this time; NULL for normal passwords.
ALTER TABLE users ADD COLUMN temp_password_expires_at timestamptz;
