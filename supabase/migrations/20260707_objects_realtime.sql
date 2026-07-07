-- Publish `objects` row changes to Realtime so the dashboard object browser
-- updates live. RLS (20260707_rls_realtime.sql) scopes rows per user.
--
-- REPLICA IDENTITY FULL ships the full old row on UPDATE/DELETE so Realtime can
-- evaluate RLS for those events (needed for delete events to reach the owner).
-- Also applied to upload_progress for reliable progress delete events.

ALTER TABLE objects REPLICA IDENTITY FULL;
ALTER TABLE upload_progress REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'objects'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE objects;
  END IF;
END $$;
