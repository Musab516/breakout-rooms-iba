-- SCRUM-12: lock a verification code after 5 wrong guesses.
-- Safe to run more than once. Run in the Supabase SQL editor.
ALTER TABLE public.email_verification_codes
  ADD COLUMN IF NOT EXISTS failed_attempts SMALLINT NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0);
