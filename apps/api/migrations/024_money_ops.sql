-- Refund creation is idempotent per order: replaying the same request_key with the same payload returns
-- the existing refund; reusing it with a different payload is a conflict.
ALTER TABLE refund_requests ADD COLUMN request_key text, ADD COLUMN fingerprint text;
CREATE UNIQUE INDEX refund_requests_order_request_key ON refund_requests (order_id, request_key) WHERE request_key IS NOT NULL;

-- Why the money goes back: returned goods (amount bounded by their net value), goodwill compensation
-- without a return (spoiled produce), or a cancelled order.
ALTER TABLE refund_requests
  ADD COLUMN kind text NOT NULL DEFAULT 'COMPENSATION' CHECK (kind IN ('COMPENSATION','RETURN','CANCEL')),
  ADD COLUMN return_id uuid REFERENCES order_returns(id),
  ADD COLUMN shipping_vnd int NOT NULL DEFAULT 0 CHECK (shipping_vnd >= 0);
CREATE UNIQUE INDEX refund_requests_one_per_return ON refund_requests (return_id) WHERE status <> 'REJECTED';

-- A recall must not count a failed delivery as goods the customer received.
ALTER TABLE recall_contacts DROP CONSTRAINT recall_contacts_stage_check;
ALTER TABLE recall_contacts ADD CONSTRAINT recall_contacts_stage_check
  CHECK (stage IN ('PRE_SHIP','SHIPPING','DELIVERED','FAILED'));
