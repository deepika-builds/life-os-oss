-- Add weight_entries table (Track 1b, Task 1).
-- Idempotent: safe to run multiple times. Mirrors 0004_push_subscriptions.sql's
-- per-user table pattern: user_id FK, RLS enabled, owner-only policies for the
-- `authenticated` role. service_role bypasses RLS automatically.

CREATE TABLE IF NOT EXISTS public.weight_entries (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date       date NOT NULL,
  weight_kg  numeric NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT weight_entries_user_date_key UNIQUE (user_id, date)
);
CREATE INDEX IF NOT EXISTS weight_entries_user_id_idx
  ON public.weight_entries (user_id);

ALTER TABLE public.weight_entries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS weight_entries_select ON public.weight_entries;
CREATE POLICY weight_entries_select ON public.weight_entries
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS weight_entries_insert ON public.weight_entries;
CREATE POLICY weight_entries_insert ON public.weight_entries
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS weight_entries_update ON public.weight_entries;
CREATE POLICY weight_entries_update ON public.weight_entries
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS weight_entries_delete ON public.weight_entries;
CREATE POLICY weight_entries_delete ON public.weight_entries
  FOR DELETE TO authenticated USING (auth.uid() = user_id);
