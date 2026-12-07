-- SCRUM-32/33/34: record who changed a room, what changed and when (D4 11.2).
-- Safe to run more than once. Run in the Supabase SQL editor.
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
