-- Our reaction to a guest's written feedback ("Beter"), added by hand in the admin.
ALTER TABLE booking_feedback ADD COLUMN IF NOT EXISTS reply_note text;
ALTER TABLE booking_feedback ADD COLUMN IF NOT EXISTS replied_at timestamptz;
