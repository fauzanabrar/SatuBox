-- Align Supabase RLS with the app's NextAuth identity.
--
-- Clients get a short-lived Supabase JWT from /api/v2/realtime-token that
-- carries a `username` claim; the policies below scope rows by that claim.
-- Server-side code uses the SERVICE-ROLE key, which BYPASSES RLS, so these
-- policies only affect browser / Realtime access.
--
-- PREREQUISITE: SUPABASE_SERVICE_ROLE_KEY must be set for the web app AND the
-- worker before applying this — otherwise their writes (which would fall back
-- to the anon key) will be denied once RLS is on.

-- upload_progress: a user sees only their own upload rows.
ALTER TABLE upload_progress ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON upload_progress TO authenticated;

DROP POLICY IF EXISTS upload_progress_select_own ON upload_progress;
CREATE POLICY upload_progress_select_own ON upload_progress
  FOR SELECT TO authenticated
  USING (
    uploader_username = (auth.jwt() ->> 'username')
    OR storage_owner_username = (auth.jwt() ->> 'username')
  );

-- objects: an owner sees only their own objects.
ALTER TABLE objects ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON objects TO authenticated;

DROP POLICY IF EXISTS objects_select_own ON objects;
CREATE POLICY objects_select_own ON objects
  FOR SELECT TO authenticated
  USING (owner_username = (auth.jwt() ->> 'username'));

-- Publish upload_progress row changes to Realtime (idempotent).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'upload_progress'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE upload_progress;
  END IF;
END $$;
