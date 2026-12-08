-- Enables in-app and email reminders for approved bookings.
-- Safe to run more than once in the Supabase SQL editor.
BEGIN;

DO $$
DECLARE constraint_row RECORD;
BEGIN
  FOR constraint_row IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.notifications'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) LIKE '%BOOKING_SUBMITTED%'
  LOOP
    EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT %I', constraint_row.conname);
  END LOOP;
END $$;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('BOOKING_SUBMITTED','BOOKING_APPROVED','BOOKING_REJECTED','BOOKING_CANCELLED','BOOKING_REMINDER'));

CREATE TABLE IF NOT EXISTS public.booking_reminders (
  booking_id TEXT PRIMARY KEY REFERENCES public.bookings(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  email_sent_at TIMESTAMPTZ,
  email_attempts SMALLINT NOT NULL DEFAULT 0 CHECK (email_attempts BETWEEN 0 AND 3),
  last_attempt_at TIMESTAMPTZ,
  last_email_error TEXT
);

ALTER TABLE public.booking_reminders ENABLE ROW LEVEL SECURITY;

COMMIT;
