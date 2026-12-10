-- When an outreach prospect opened (YYYY-MM or YYYY), for bars that are new in the last year.
ALTER TABLE outreach_prospects ADD COLUMN IF NOT EXISTS opened text;
