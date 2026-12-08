-- Our reaction to a melding, added by hand in the admin (a call, WhatsApp, a
-- mail from our own inbox). Mails sent from a script show up from email_log.
ALTER TABLE feedback_reports ADD COLUMN IF NOT EXISTS reply_note text;
ALTER TABLE feedback_reports ADD COLUMN IF NOT EXISTS replied_at timestamptz;
