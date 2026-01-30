import { createClient } from "@supabase/supabase-js";

export type UploadProgressState =
  | "queued"
  | "uploading"
  | "completed"
  | "error";

export type UploadProgressData = {
  upload_id: string;
  state: UploadProgressState;
  uploaded_bytes?: number;
  total_bytes?: number | null;
  uploader_username?: string | null;
  storage_owner_username?: string | null;
  target_folder_id?: string | null;
  file_name?: string;
  file_id?: string;
  error?: string;
  created_at?: string;
  updated_at?: string;
};

export type UploadProgressUpdate = {
  state?: UploadProgressState;
  uploaded_bytes?: number;
  total_bytes?: number | null;
  file_name?: string;
  file_id?: string;
  error?: string;
};

export type UploadProgressMeta = {
  uploaderUsername?: string | null;
  storageOwnerUsername?: string | null;
  targetFolderId?: string | null;
};

// Create a server-side Supabase client for background worker
const getSupabaseClient = () => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error("Missing Supabase configuration");
  }

  return createClient(supabaseUrl, supabaseKey);
};

export const createUploadProgress = async (
  uploadId: string,
  state: UploadProgressState = "queued",
  meta: UploadProgressMeta = {},
) => {
  const supabase = getSupabaseClient();

  console.log(`Creating upload progress for ${uploadId} with state ${state}`);

  // Use upsert to avoid conflicts if record already exists
  const { error } = await supabase.from("upload_progress").upsert(
    {
      upload_id: uploadId,
      state,
      uploaded_bytes: 0,
      total_bytes: null,
      uploader_username: meta.uploaderUsername ?? null,
      storage_owner_username: meta.storageOwnerUsername ?? null,
      target_folder_id: meta.targetFolderId ?? null,
      updated_at: new Date().toISOString(),
    },
    {
      onConflict: "upload_id",
    },
  );

  if (error) {
    console.error("Failed to create upload progress:", error);
    throw error;
  }

  console.log(`Successfully created upload progress for ${uploadId}`);
};

export const updateUploadProgress = async (
  uploadId: string,
  update: UploadProgressUpdate,
) => {
  const supabase = getSupabaseClient();

  const { error } = await supabase
    .from("upload_progress")
    .update({
      ...update,
      updated_at: new Date().toISOString(),
    })
    .eq("upload_id", uploadId);

  if (error) {
    console.warn("Failed to update upload progress:", error);
  }
};

export const getUploadProgress = async (
  uploadId: string,
): Promise<UploadProgressData | null> => {
  const supabase = getSupabaseClient();

  const { data, error } = await supabase
    .from("upload_progress")
    .select("*")
    .eq("upload_id", uploadId)
    .maybeSingle(); // Use maybeSingle() instead of single() to avoid error when 0 rows

  if (error) {
    console.error("Failed to get upload progress:", error);
    return null;
  }

  return data;
};

export const deleteUploadProgress = async (uploadId: string) => {
  const supabase = getSupabaseClient();

  const { error } = await supabase
    .from("upload_progress")
    .delete()
    .eq("upload_id", uploadId);

  if (error) {
    console.warn("Failed to delete upload progress:", error);
  }
};

// Cleanup old progress records (run periodically)
export const cleanupOldProgress = async (olderThanHours: number = 24) => {
  const supabase = getSupabaseClient();
  const cutoff = new Date();
  cutoff.setHours(cutoff.getHours() - olderThanHours);

  const { error } = await supabase
    .from("upload_progress")
    .delete()
    .lt("updated_at", cutoff.toISOString());

  if (error) {
    console.warn("Failed to cleanup old progress:", error);
  }
};
