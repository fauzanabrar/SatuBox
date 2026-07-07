-- Object index for the object-storage API (flat keyspace over the storage
-- driver). Bytes live in the backend (Google Drive today); this table is the
-- source of truth for which objects exist, who owns them, and their metadata.
CREATE TABLE IF NOT EXISTS objects (
  id UUID DEFAULT uuid_generate_v4() PRIMARY KEY,
  owner_username VARCHAR(255) NOT NULL,
  bucket VARCHAR(255) NOT NULL DEFAULT 'default',
  object_key TEXT NOT NULL,
  backend TEXT NOT NULL DEFAULT 'gdrive',
  backend_id TEXT NOT NULL,
  size_bytes BIGINT DEFAULT 0,
  content_type TEXT,
  etag TEXT,
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (owner_username, bucket, object_key)
);

-- Prefix listing (WHERE object_key LIKE 'prefix%') uses text_pattern_ops.
CREATE INDEX IF NOT EXISTS idx_objects_owner_bucket_key
  ON objects (owner_username, bucket, object_key text_pattern_ops);
