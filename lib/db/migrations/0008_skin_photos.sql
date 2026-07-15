-- Add skin_photos table + Storage bucket (Track 1b, Task 1) — the app's
-- FIRST blob seam. Idempotent: safe to run multiple times. Table follows
-- 0005_weight_entries.sql's per-user table pattern: user_id FK, RLS
-- enabled, owner-only policies for the `authenticated` role. service_role
-- bypasses RLS automatically.
--
-- `storage_path` (not a URL) is the durable pointer — `${user_id}/${id}.jpg`
-- inside the `skin-photos` bucket (lib/storage/supabase-adapter.ts). URLs
-- are never persisted: they're signed, ~1h-expiring links minted fresh on
-- every read via `createSignedUrl` (mirrors the Notion adapter's NO-CACHE
-- deviation — see lib/skin-photos.ts's module header).
--
-- TODO(orphan-reconcile): periodic bucket-minus-rows sweep. uploadSkinPhoto
-- best-effort-removes the blob when the row insert fails, but if that remove
-- itself also fails the Storage object is orphaned (invisible to reads,
-- which only iterate skin_photos rows, but it still occupies the bucket).
-- A scheduled job that lists `skin-photos` objects and deletes any whose
-- path lacks a matching skin_photos.storage_path row would close the gap.

CREATE TABLE IF NOT EXISTS public.skin_photos (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  date          date NOT NULL,
  storage_path  text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS skin_photos_user_id_idx
  ON public.skin_photos (user_id);
CREATE INDEX IF NOT EXISTS skin_photos_user_date_idx
  ON public.skin_photos (user_id, date);

ALTER TABLE public.skin_photos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS skin_photos_select ON public.skin_photos;
CREATE POLICY skin_photos_select ON public.skin_photos
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS skin_photos_insert ON public.skin_photos;
CREATE POLICY skin_photos_insert ON public.skin_photos
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS skin_photos_update ON public.skin_photos;
CREATE POLICY skin_photos_update ON public.skin_photos
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS skin_photos_delete ON public.skin_photos;
CREATE POLICY skin_photos_delete ON public.skin_photos
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

-- ── Storage bucket + policies ───────────────────────────────────────────────
-- Private bucket (public = false): every read goes through a signed URL
-- minted server-side (RLS on storage.objects below still gates who can mint
-- one via the authenticated client, and who can upload/delete directly).
INSERT INTO storage.buckets (id, name, public)
VALUES ('skin-photos', 'skin-photos', false)
ON CONFLICT (id) DO NOTHING;

-- Standard Supabase per-user-folder policy shape: objects are scoped by the
-- first path segment, which the adapter always sets to auth.uid() (see
-- uploadSkinPhoto's `${user_id}/${id}.jpg` path). storage.foldername(name)
-- splits the object key on "/" and returns the path segments as an array;
-- [1] is the first segment.
DROP POLICY IF EXISTS skin_photos_objects_select ON storage.objects;
CREATE POLICY skin_photos_objects_select ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'skin-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
DROP POLICY IF EXISTS skin_photos_objects_insert ON storage.objects;
CREATE POLICY skin_photos_objects_insert ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'skin-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
DROP POLICY IF EXISTS skin_photos_objects_delete ON storage.objects;
CREATE POLICY skin_photos_objects_delete ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'skin-photos'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
