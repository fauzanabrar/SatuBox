import { createClient } from "@supabase/supabase-js";

/**
 * Object index — the flat keyspace for the object-storage API.
 *
 * Maps `(owner_username, bucket, object_key)` → a backend blob (`backend` +
 * `backend_id`) plus metadata. This is what gives O(1) key lookups, overwrite
 * semantics (unique key), and prefix listing that Google Drive's folder model
 * can't provide on its own. The bytes live in the storage driver; this table
 * is the source of truth for what objects exist and who owns them.
 */

export type ObjectRecord = {
  id: string;
  owner_username: string;
  bucket: string;
  object_key: string;
  backend: string;
  backend_id: string;
  size_bytes: number;
  content_type: string | null;
  etag: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
};

export type ObjectUpsertInput = {
  ownerUsername: string;
  bucket: string;
  objectKey: string;
  backend: string;
  backendId: string;
  sizeBytes: number;
  contentType?: string | null;
  etag?: string | null;
  metadata?: Record<string, unknown> | null;
};

const getSupabaseClient = () => {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    throw new Error("Missing Supabase configuration");
  }

  return createClient(url, key);
};

export const getObjectRecord = async (
  ownerUsername: string,
  bucket: string,
  objectKey: string,
): Promise<ObjectRecord | null> => {
  const supabase = getSupabaseClient();

  const { data, error } = await supabase
    .from("objects")
    .select("*")
    .eq("owner_username", ownerUsername)
    .eq("bucket", bucket)
    .eq("object_key", objectKey)
    .maybeSingle();

  if (error) {
    console.error("Failed to get object record:", error);
    return null;
  }

  return (data as ObjectRecord) ?? null;
};

export const upsertObjectRecord = async (
  input: ObjectUpsertInput,
): Promise<ObjectRecord> => {
  const supabase = getSupabaseClient();

  const { data, error } = await supabase
    .from("objects")
    .upsert(
      {
        owner_username: input.ownerUsername,
        bucket: input.bucket,
        object_key: input.objectKey,
        backend: input.backend,
        backend_id: input.backendId,
        size_bytes: input.sizeBytes,
        content_type: input.contentType ?? null,
        etag: input.etag ?? null,
        metadata: input.metadata ?? null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "owner_username,bucket,object_key" },
    )
    .select("*")
    .single();

  if (error) {
    throw error;
  }

  return data as ObjectRecord;
};

export const deleteObjectRecord = async (
  ownerUsername: string,
  bucket: string,
  objectKey: string,
): Promise<void> => {
  const supabase = getSupabaseClient();

  const { error } = await supabase
    .from("objects")
    .delete()
    .eq("owner_username", ownerUsername)
    .eq("bucket", bucket)
    .eq("object_key", objectKey);

  if (error) {
    throw error;
  }
};

export type ListObjectsInput = {
  ownerUsername: string;
  bucket: string;
  prefix?: string;
  limit: number;
  offset: number;
};

export const listObjectRecords = async (
  input: ListObjectsInput,
): Promise<{ objects: ObjectRecord[]; hasMore: boolean }> => {
  const supabase = getSupabaseClient();

  // Fetch one extra row to compute `hasMore` without a second count query.
  let query = supabase
    .from("objects")
    .select("*")
    .eq("owner_username", input.ownerUsername)
    .eq("bucket", input.bucket)
    .order("object_key", { ascending: true })
    .range(input.offset, input.offset + input.limit);

  if (input.prefix) {
    query = query.like("object_key", `${input.prefix}%`);
  }

  const { data, error } = await query;

  if (error) {
    throw error;
  }

  const rows = (data as ObjectRecord[]) ?? [];
  const hasMore = rows.length > input.limit;

  return {
    objects: hasMore ? rows.slice(0, input.limit) : rows,
    hasMore,
  };
};
