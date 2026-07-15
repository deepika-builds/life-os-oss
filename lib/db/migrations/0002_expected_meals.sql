-- Add expected_meals column to health_profile.
-- Idempotent: safe to run on a database that already has the column.
ALTER TABLE public.health_profile
  ADD COLUMN IF NOT EXISTS expected_meals integer;
