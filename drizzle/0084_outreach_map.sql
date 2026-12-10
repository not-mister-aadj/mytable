-- Outreach prospects on the Cijfers map: coordinates, and what their wine list looks like.
ALTER TABLE outreach_prospects ADD COLUMN IF NOT EXISTS lat double precision;
ALTER TABLE outreach_prospects ADD COLUMN IF NOT EXISTS lng double precision;
ALTER TABLE outreach_prospects ADD COLUMN IF NOT EXISTS wine_list text;
ALTER TABLE outreach_prospects ADD COLUMN IF NOT EXISTS wine_list_note text;
ALTER TABLE outreach_prospects ADD COLUMN IF NOT EXISTS wine_list_checked_at timestamptz;
