-- Add saved_meals table (Track 1b, Task 1).
-- Idempotent: safe to run multiple times. Mirrors 0005_weight_entries.sql's
-- per-user table pattern: user_id FK, RLS enabled, owner-only policies for
-- the `authenticated` role. service_role bypasses RLS automatically.
--
-- Unlike weight_entries (one row per user per date), every combo save is a
-- new row — there's no natural upsert key, so no UNIQUE constraint here.
-- `items` is jsonb (a frozen AnalyzedFood[] snapshot); the Notion adapter
-- stores the equivalent JSON string chunked across rich_text segments
-- (lib/saved-meals.ts splitForRichText) to work around Notion's
-- 2000-char-per-segment cap — Postgres jsonb has no such limit.

CREATE TABLE IF NOT EXISTS public.saved_meals (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name       text NOT NULL,
  items      jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saved_meals_user_id_idx
  ON public.saved_meals (user_id);

ALTER TABLE public.saved_meals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS saved_meals_select ON public.saved_meals;
CREATE POLICY saved_meals_select ON public.saved_meals
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS saved_meals_insert ON public.saved_meals;
CREATE POLICY saved_meals_insert ON public.saved_meals
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS saved_meals_update ON public.saved_meals;
CREATE POLICY saved_meals_update ON public.saved_meals
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS saved_meals_delete ON public.saved_meals;
CREATE POLICY saved_meals_delete ON public.saved_meals
  FOR DELETE TO authenticated USING (auth.uid() = user_id);
