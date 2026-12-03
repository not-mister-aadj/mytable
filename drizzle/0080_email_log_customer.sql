-- Every mail is tied to the customer it went to, not only to the address.
-- An address can change (a typo, a new mailbox); the customer stays the
-- same, so what they were sent stays theirs.
ALTER TABLE email_log ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES customers(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS email_log_customer_sent_idx ON email_log (customer_id, sent_at);

-- Filled on every insert, from the app and from scripts alike.
CREATE OR REPLACE FUNCTION email_log_set_customer() RETURNS trigger AS $$
BEGIN
  IF NEW.customer_id IS NULL THEN
    SELECT id INTO NEW.customer_id FROM customers WHERE email_normalized = NEW.email_normalized LIMIT 1;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS email_log_set_customer ON email_log;
CREATE TRIGGER email_log_set_customer BEFORE INSERT ON email_log
  FOR EACH ROW EXECUTE FUNCTION email_log_set_customer();

-- Mailed before they became a customer (an invite, a waitlist): theirs once they are.
CREATE OR REPLACE FUNCTION customers_claim_email_log() RETURNS trigger AS $$
BEGIN
  UPDATE email_log SET customer_id = NEW.id
    WHERE customer_id IS NULL AND email_normalized = NEW.email_normalized;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS customers_claim_email_log ON customers;
CREATE TRIGGER customers_claim_email_log AFTER INSERT ON customers
  FOR EACH ROW EXECUTE FUNCTION customers_claim_email_log();

-- What was sent so far.
UPDATE email_log l SET customer_id = c.id
  FROM customers c
  WHERE l.customer_id IS NULL AND c.email_normalized = l.email_normalized;
