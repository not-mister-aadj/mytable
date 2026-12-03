-- A seat freed by a late cancellation that nobody on the waitlist fits or
-- takes goes back on sale for everyone; this marks when that happened.
ALTER TABLE seat_releases ADD COLUMN IF NOT EXISTS opened_at timestamptz;
