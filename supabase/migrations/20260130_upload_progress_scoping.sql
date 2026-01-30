-- Add per-user scoping to upload_progress

ALTER TABLE upload_progress
  ADD COLUMN IF NOT EXISTS uploader_username VARCHAR(255),
  ADD COLUMN IF NOT EXISTS storage_owner_username VARCHAR(255),
  ADD COLUMN IF NOT EXISTS target_folder_id VARCHAR(255);

CREATE INDEX IF NOT EXISTS idx_upload_progress_uploader
  ON upload_progress (uploader_username);

CREATE INDEX IF NOT EXISTS idx_upload_progress_owner
  ON upload_progress (storage_owner_username);

-- Optional: backfill existing rows if you can attribute ownership.
-- UPDATE upload_progress SET uploader_username = ?, storage_owner_username = ? WHERE ...;
