CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  name VARCHAR(100) NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 100),
  email VARCHAR(254) NOT NULL UNIQUE CHECK (email = lower(email)),
  erp CHAR(5) UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('Student', 'Admin')),
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT user_role_erp_check CHECK (
    (role='Student' AND erp IS NOT NULL AND erp ~ '^[0-9]{5}$') OR
    (role='Admin' AND erp IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS public.email_verification_codes (
  id BIGSERIAL PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  code_hash CHAR(64) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  failed_attempts SMALLINT NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.email_verification_codes
  ADD COLUMN IF NOT EXISTS failed_attempts SMALLINT NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0);
CREATE INDEX IF NOT EXISTS idx_verification_user_created ON public.email_verification_codes(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.rooms (
  id TEXT PRIMARY KEY,
  name VARCHAR(100) NOT NULL UNIQUE,
  location VARCHAR(100) NOT NULL,
  capacity INTEGER NOT NULL CHECK (capacity BETWEEN 1 AND 50),
  status TEXT NOT NULL DEFAULT 'Active' CHECK (status IN ('Active','Inactive')),
  bookable_start TIME NOT NULL DEFAULT TIME '09:00',
  bookable_end TIME NOT NULL DEFAULT TIME '17:00',
  facilities TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (bookable_end > bookable_start)
);

CREATE TABLE IF NOT EXISTS public.room_blocks (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES public.rooms(id),
  date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  reason VARCHAR(300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_time > start_time)
);
CREATE INDEX IF NOT EXISTS idx_room_blocks_date ON public.room_blocks(room_id,date);

CREATE TABLE IF NOT EXISTS public.bookings (
  id TEXT PRIMARY KEY,
  student_id TEXT NOT NULL REFERENCES public.users(id),
  room_id TEXT NOT NULL REFERENCES public.rooms(id),
  date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  purpose VARCHAR(200) NOT NULL CHECK (char_length(purpose) BETWEEN 3 AND 200),
  attendee_count INTEGER NOT NULL CHECK (attendee_count BETWEEN 1 AND 50),
  status TEXT NOT NULL DEFAULT 'Pending'
    CHECK (status IN ('Pending','Approved','Rejected','Cancelled','Completed')),
  reviewed_by TEXT REFERENCES public.users(id),
  reviewed_at TIMESTAMPTZ,
  review_reason VARCHAR(300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_time > start_time),
  CHECK (EXTRACT(MINUTE FROM start_time)=0 AND EXTRACT(SECOND FROM start_time)=0),
  CHECK (EXTRACT(MINUTE FROM end_time)=0 AND EXTRACT(SECOND FROM end_time)=0),
  CHECK (end_time - start_time BETWEEN INTERVAL '1 hour' AND INTERVAL '3 hours')
);
CREATE INDEX IF NOT EXISTS idx_bookings_student ON public.bookings(student_id, date DESC);
CREATE INDEX IF NOT EXISTS idx_bookings_room_date ON public.bookings(room_id, date, status);

-- Prevent overlapping approved bookings; adjacent time slots are allowed.
-- Approval logic must also check room closures and capacity in a transaction.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'no_approved_booking_overlap'
      AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings ADD CONSTRAINT no_approved_booking_overlap
      EXCLUDE USING gist (
        room_id WITH =,
        tsrange((date + start_time), (date + end_time), '[)') WITH &&
      ) WHERE (status = 'Approved');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.booking_events (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES public.bookings(id),
  type TEXT NOT NULL CHECK (type IN (
    'BOOKING_SUBMITTED','BOOKING_APPROVED','BOOKING_REJECTED','BOOKING_CANCELLED','BOOKING_COMPLETED'
  )),
  status TEXT NOT NULL CHECK (status IN ('Pending','Approved','Rejected','Cancelled','Completed')),
  performed_by TEXT REFERENCES public.users(id),
  reason VARCHAR(300),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_booking_events_booking ON public.booking_events(booking_id,created_at);

CREATE TABLE IF NOT EXISTS public.notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES public.users(id),
  booking_id TEXT NOT NULL REFERENCES public.bookings(id),
  type TEXT NOT NULL CHECK (type IN ('BOOKING_SUBMITTED','BOOKING_APPROVED','BOOKING_REJECTED','BOOKING_CANCELLED','BOOKING_REMINDER')),
  message TEXT NOT NULL,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON public.notifications(user_id,read,created_at DESC);

-- Idempotent reminder outbox: one in-app reminder per approved booking, with bounded email retries.
CREATE TABLE IF NOT EXISTS public.booking_reminders (
  booking_id TEXT PRIMARY KEY REFERENCES public.bookings(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  email_sent_at TIMESTAMPTZ,
  email_attempts SMALLINT NOT NULL DEFAULT 0 CHECK (email_attempts BETWEEN 0 AND 3),
  last_attempt_at TIMESTAMPTZ,
  last_email_error TEXT
);

-- Restrict access through Supabase's REST interface.
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_verification_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.room_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_reminders ENABLE ROW LEVEL SECURITY;
CREATE TABLE IF NOT EXISTS public.room_changes (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES public.rooms(id),
  changed_by TEXT NOT NULL REFERENCES public.users(id),
  action TEXT NOT NULL CHECK (action IN ('EDITED','DEACTIVATED','REACTIVATED','AVAILABILITY_UPDATED')),
  changes JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_room_changes_room_created ON public.room_changes(room_id, created_at DESC);
ALTER TABLE public.room_changes ENABLE ROW LEVEL SECURITY;
