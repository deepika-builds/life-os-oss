-- ============================================================================
-- 0001_init.sql — Multi-tenant Life-OS schema for Supabase Postgres
-- ----------------------------------------------------------------------------
-- Idempotent: safe to run multiple times. Uses IF NOT EXISTS / CREATE OR
-- REPLACE / DROP POLICY IF EXISTS … then CREATE POLICY throughout.
--
-- Every per-user table:
--   • has user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE
--   • has Row Level Security ENABLED
--   • has owner-only SELECT/INSERT/UPDATE/DELETE RLS policies for the
--     `authenticated` role (auth.uid() = user_id; profiles uses auth.uid() = id)
-- service_role bypasses RLS automatically — no service_role policies are added.
-- ============================================================================

-- ── Extensions ──────────────────────────────────────────────────────────────
-- gen_random_uuid() ships with pgcrypto.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── updated_at trigger function ─────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- TABLES
-- ============================================================================

-- ── profiles ────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.profiles (
  id            uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name  text,
  dietary_prefs jsonb NOT NULL DEFAULT '{}'::jsonb,
  cuisines      text[],
  timezone      text NOT NULL DEFAULT 'Asia/Kolkata',
  targets       jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

-- ── food_library ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.food_library (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name           text NOT NULL,
  category       text,
  cuisine        text,
  serving_size   numeric,
  custom_portion text,
  nutrients      jsonb,
  frequency      text,
  source         text,
  brand          text,
  notes          text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS food_library_user_id_idx
  ON public.food_library (user_id);

-- ── daily_nutrition_log ─────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.daily_nutrition_log (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date         date NOT NULL,
  meal_type    text,
  input_method text,
  name         text,
  nutrients    jsonb,
  hunger_level integer,
  notes        text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS daily_nutrition_log_user_id_idx
  ON public.daily_nutrition_log (user_id);
CREATE INDEX IF NOT EXISTS daily_nutrition_log_user_date_idx
  ON public.daily_nutrition_log (user_id, date);

-- ── meal_log_items ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.meal_log_items (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  parent_log_id       uuid NOT NULL REFERENCES public.daily_nutrition_log(id) ON DELETE CASCADE,
  food_item_id        uuid REFERENCES public.food_library(id) ON DELETE SET NULL,
  quantity            numeric,
  portion_description text,
  nutrients           jsonb,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS meal_log_items_user_id_idx
  ON public.meal_log_items (user_id);
CREATE INDEX IF NOT EXISTS meal_log_items_parent_log_id_idx
  ON public.meal_log_items (parent_log_id);

-- ── health_profile ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.health_profile (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                 uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  weight                  numeric,
  height                  numeric,
  age                     integer,
  body_fat_percent        numeric,
  muscle_mass             numeric,
  bmr                     numeric,
  tdee                    numeric,
  calorie_target          numeric,
  protein_target          numeric,
  sat_fat_limit           numeric,
  step_goal               integer,
  target_weight           numeric,
  target_body_fat_percent numeric,
  data                    jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS health_profile_user_id_idx
  ON public.health_profile (user_id);

-- ── cycle_tracker ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.cycle_tracker (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date          date NOT NULL,
  cycle_number  integer,
  period_start  date,
  period_end    date,
  period_length integer,
  cycle_length  integer,
  current_phase text,
  symptoms      text[],
  notes         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cycle_tracker_user_id_idx
  ON public.cycle_tracker (user_id);
CREATE INDEX IF NOT EXISTS cycle_tracker_user_date_idx
  ON public.cycle_tracker (user_id, date);

-- ── wellness_log ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.wellness_log (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date                date NOT NULL,
  time                text,
  mood_score          text,
  mood_tags           text[],
  journal_entry       text,
  journal_prompt      text,
  meditation_done     boolean NOT NULL DEFAULT false,
  meditation_duration numeric,
  meditation_type     text,
  cycle_phase         text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS wellness_log_user_id_idx
  ON public.wellness_log (user_id);
CREATE INDEX IF NOT EXISTS wellness_log_user_date_idx
  ON public.wellness_log (user_id, date);

-- ── skincare_log ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.skincare_log (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date        date NOT NULL,
  am_done     boolean NOT NULL DEFAULT false,
  am_products text[],
  pm_done     boolean NOT NULL DEFAULT false,
  pm_products text[],
  skin_notes  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS skincare_log_user_id_idx
  ON public.skincare_log (user_id);
CREATE INDEX IF NOT EXISTS skincare_log_user_date_idx
  ON public.skincare_log (user_id, date);

-- ── fitness_log ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.fitness_log (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id               uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date                  date NOT NULL,
  steps                 integer,
  active_calories       numeric,
  resting_calories      numeric,
  workouts              jsonb,
  move_ring_percent     numeric,
  exercise_ring_percent numeric,
  stand_ring_percent    numeric,
  vo2_max               numeric,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS fitness_log_user_id_idx
  ON public.fitness_log (user_id);
-- One fitness row per user per day (mirrors createOrUpdateFitness upsert-by-date).
CREATE UNIQUE INDEX IF NOT EXISTS fitness_log_user_date_uniq
  ON public.fitness_log (user_id, date);

-- ── subscriptions ───────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.subscriptions (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                  uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  plan                     text NOT NULL DEFAULT 'free',
  status                   text NOT NULL DEFAULT 'active',
  razorpay_subscription_id text,
  razorpay_customer_id     text,
  current_period_end       timestamptz,
  quotas                   jsonb,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS subscriptions_user_id_idx
  ON public.subscriptions (user_id);

-- ── usage_counters ──────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.usage_counters (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  period        text NOT NULL, -- YYYY-MM
  voice_minutes numeric NOT NULL DEFAULT 0,
  ai_calls      integer NOT NULL DEFAULT 0,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT usage_counters_user_period_key UNIQUE (user_id, period)
);
CREATE INDEX IF NOT EXISTS usage_counters_user_id_idx
  ON public.usage_counters (user_id);

-- ============================================================================
-- updated_at TRIGGERS (only on tables that carry updated_at)
-- ============================================================================
DROP TRIGGER IF EXISTS set_updated_at ON public.profiles;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_updated_at ON public.food_library;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.food_library
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_updated_at ON public.health_profile;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.health_profile
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_updated_at ON public.cycle_tracker;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.cycle_tracker
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_updated_at ON public.wellness_log;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.wellness_log
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_updated_at ON public.skincare_log;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.skincare_log
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_updated_at ON public.fitness_log;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.fitness_log
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_updated_at ON public.subscriptions;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS set_updated_at ON public.usage_counters;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.usage_counters
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ============================================================================
-- ROW LEVEL SECURITY
-- ============================================================================
ALTER TABLE public.profiles            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.food_library        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_nutrition_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.meal_log_items      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.health_profile      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cycle_tracker       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wellness_log        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.skincare_log        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fitness_log         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.subscriptions       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_counters      ENABLE ROW LEVEL SECURITY;

-- ── profiles: owner = id ────────────────────────────────────────────────────
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles
  FOR SELECT TO authenticated USING (auth.uid() = id);
DROP POLICY IF EXISTS profiles_insert ON public.profiles;
CREATE POLICY profiles_insert ON public.profiles
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);
DROP POLICY IF EXISTS profiles_update ON public.profiles;
CREATE POLICY profiles_update ON public.profiles
  FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
DROP POLICY IF EXISTS profiles_delete ON public.profiles;
CREATE POLICY profiles_delete ON public.profiles
  FOR DELETE TO authenticated USING (auth.uid() = id);

-- ── food_library: owner = user_id ───────────────────────────────────────────
DROP POLICY IF EXISTS food_library_select ON public.food_library;
CREATE POLICY food_library_select ON public.food_library
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS food_library_insert ON public.food_library;
CREATE POLICY food_library_insert ON public.food_library
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS food_library_update ON public.food_library;
CREATE POLICY food_library_update ON public.food_library
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS food_library_delete ON public.food_library;
CREATE POLICY food_library_delete ON public.food_library
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ── daily_nutrition_log ─────────────────────────────────────────────────────
DROP POLICY IF EXISTS daily_nutrition_log_select ON public.daily_nutrition_log;
CREATE POLICY daily_nutrition_log_select ON public.daily_nutrition_log
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS daily_nutrition_log_insert ON public.daily_nutrition_log;
CREATE POLICY daily_nutrition_log_insert ON public.daily_nutrition_log
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS daily_nutrition_log_update ON public.daily_nutrition_log;
CREATE POLICY daily_nutrition_log_update ON public.daily_nutrition_log
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS daily_nutrition_log_delete ON public.daily_nutrition_log;
CREATE POLICY daily_nutrition_log_delete ON public.daily_nutrition_log
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ── meal_log_items ──────────────────────────────────────────────────────────
DROP POLICY IF EXISTS meal_log_items_select ON public.meal_log_items;
CREATE POLICY meal_log_items_select ON public.meal_log_items
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS meal_log_items_insert ON public.meal_log_items;
CREATE POLICY meal_log_items_insert ON public.meal_log_items
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS meal_log_items_update ON public.meal_log_items;
CREATE POLICY meal_log_items_update ON public.meal_log_items
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS meal_log_items_delete ON public.meal_log_items;
CREATE POLICY meal_log_items_delete ON public.meal_log_items
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ── health_profile ──────────────────────────────────────────────────────────
DROP POLICY IF EXISTS health_profile_select ON public.health_profile;
CREATE POLICY health_profile_select ON public.health_profile
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS health_profile_insert ON public.health_profile;
CREATE POLICY health_profile_insert ON public.health_profile
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS health_profile_update ON public.health_profile;
CREATE POLICY health_profile_update ON public.health_profile
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS health_profile_delete ON public.health_profile;
CREATE POLICY health_profile_delete ON public.health_profile
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ── cycle_tracker ───────────────────────────────────────────────────────────
DROP POLICY IF EXISTS cycle_tracker_select ON public.cycle_tracker;
CREATE POLICY cycle_tracker_select ON public.cycle_tracker
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS cycle_tracker_insert ON public.cycle_tracker;
CREATE POLICY cycle_tracker_insert ON public.cycle_tracker
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS cycle_tracker_update ON public.cycle_tracker;
CREATE POLICY cycle_tracker_update ON public.cycle_tracker
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS cycle_tracker_delete ON public.cycle_tracker;
CREATE POLICY cycle_tracker_delete ON public.cycle_tracker
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ── wellness_log ────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS wellness_log_select ON public.wellness_log;
CREATE POLICY wellness_log_select ON public.wellness_log
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS wellness_log_insert ON public.wellness_log;
CREATE POLICY wellness_log_insert ON public.wellness_log
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS wellness_log_update ON public.wellness_log;
CREATE POLICY wellness_log_update ON public.wellness_log
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS wellness_log_delete ON public.wellness_log;
CREATE POLICY wellness_log_delete ON public.wellness_log
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ── skincare_log ────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS skincare_log_select ON public.skincare_log;
CREATE POLICY skincare_log_select ON public.skincare_log
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS skincare_log_insert ON public.skincare_log;
CREATE POLICY skincare_log_insert ON public.skincare_log
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS skincare_log_update ON public.skincare_log;
CREATE POLICY skincare_log_update ON public.skincare_log
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS skincare_log_delete ON public.skincare_log;
CREATE POLICY skincare_log_delete ON public.skincare_log
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ── fitness_log ─────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS fitness_log_select ON public.fitness_log;
CREATE POLICY fitness_log_select ON public.fitness_log
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS fitness_log_insert ON public.fitness_log;
CREATE POLICY fitness_log_insert ON public.fitness_log
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS fitness_log_update ON public.fitness_log;
CREATE POLICY fitness_log_update ON public.fitness_log
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS fitness_log_delete ON public.fitness_log;
CREATE POLICY fitness_log_delete ON public.fitness_log
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ── subscriptions ───────────────────────────────────────────────────────────
DROP POLICY IF EXISTS subscriptions_select ON public.subscriptions;
CREATE POLICY subscriptions_select ON public.subscriptions
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS subscriptions_insert ON public.subscriptions;
CREATE POLICY subscriptions_insert ON public.subscriptions
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS subscriptions_update ON public.subscriptions;
CREATE POLICY subscriptions_update ON public.subscriptions
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS subscriptions_delete ON public.subscriptions;
CREATE POLICY subscriptions_delete ON public.subscriptions
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ── usage_counters ──────────────────────────────────────────────────────────
DROP POLICY IF EXISTS usage_counters_select ON public.usage_counters;
CREATE POLICY usage_counters_select ON public.usage_counters
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS usage_counters_insert ON public.usage_counters;
CREATE POLICY usage_counters_insert ON public.usage_counters
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS usage_counters_update ON public.usage_counters;
CREATE POLICY usage_counters_update ON public.usage_counters
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS usage_counters_delete ON public.usage_counters;
CREATE POLICY usage_counters_delete ON public.usage_counters
  FOR DELETE TO authenticated USING (auth.uid() = user_id);
