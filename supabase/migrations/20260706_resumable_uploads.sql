-- Persistent store for in-progress resumable upload sessions.
-- Replaces the in-memory Map previously kept in
-- app/api/v2/drive/[[...id]]/route.ts, which did not survive serverless
-- fan-out (chunk PUTs could land on a different instance than the opener).

CREATE TABLE IF NOT EXISTS resumable_uploads (
  upload_id TEXT PRIMARY KEY,
  upload_url TEXT NOT NULL,
  target_folder_id VARCHAR(255),
  uploader_username VARCHAR(255),
  mime_type TEXT,
  file_name TEXT,
  total_bytes BIGINT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_resumable_uploads_created
  ON resumable_uploads(created_at);
