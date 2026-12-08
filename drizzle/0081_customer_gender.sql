-- Gender, asked once with the intro questions and kept on the person.
-- Admin only (the seating); never shown to the table.
ALTER TABLE customers ADD COLUMN IF NOT EXISTS gender text
  CHECK (gender IN ('female', 'male', 'other', 'unspecified'));

-- What guests already told us in the old table quiz.
UPDATE customers c
   SET gender = u.raw_user_meta_data -> 'jouw_tafel_quiz' -> 'answers' ->> 'gender'
  FROM auth.users u
 WHERE c.gender IS NULL
   AND lower(u.email) = c.email_normalized
   AND u.raw_user_meta_data -> 'jouw_tafel_quiz' -> 'answers' ->> 'gender' IN ('female', 'male', 'other', 'unspecified');
