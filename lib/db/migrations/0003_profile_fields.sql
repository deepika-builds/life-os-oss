-- Add profile / identity columns to health_profile (Plan 6).
-- Idempotent: safe to run on a database that already has the columns.
ALTER TABLE public.health_profile
  ADD COLUMN IF NOT EXISTS name         text,
  ADD COLUMN IF NOT EXISTS diet_pattern text,
  ADD COLUMN IF NOT EXISTS cuisines     text[],
  ADD COLUMN IF NOT EXISTS avoid_foods  text[],
  ADD COLUMN IF NOT EXISTS units        text;
