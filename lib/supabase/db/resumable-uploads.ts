import { createClient } from "@supabase/supabase-js";

/**
 * Persistent store for in-progress resumable upload sessions.
 *
 * Replaces the previous module-level in-memory Map in
 * app/api/v2/drive/[[...id]]/route.ts, which did not survive Vercel serverless
 * fan-out (a chunk PUT could hit a different instance than the one that opened
 * the session). Sessions are short-lived (6h TTL) and cleaned lazily.
 */

export type ResumableUploadSession = {
  uploadUrl: string;
  targetFolderId: string;
  uploaderUsername: string;
  mimeType: string;
  fileName: string;
  totalBytes: number;
  createdAt: number; // epoch ms
};

export const RESUMABLE_UPLOAD_TTL_MS = 6 * 60 * 60 * 1000;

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

export const saveResumableSession = async (
  uploadId: string,
  session: ResumableUploadSession,
) => {
  const supabase = getSupabaseClient();

  const { error } = await supabase.from("resumable_uploads").upsert(
    {
      upload_id: uploadId,
      upload_url: session.uploadUrl,
      target_folder_id: session.targetFolderId,
      uploader_username: session.uploaderUsername,
      mime_type: session.mimeType,
      file_name: session.fileName,
      total_bytes: session.totalBytes,
      created_at: new Date(session.createdAt).toISOString(),
    },
    { onConflict: "upload_id" },
  );

  if (error) {
    throw error;
  }
};

export const getResumableSession = async (
  uploadId: string,
): Promise<ResumableUploadSession | null> => {
  const supabase = getSupabaseClient();

  const { data, error } = await supabase
    .from("resumable_uploads")
    .select("*")
    .eq("upload_id", uploadId)
    .maybeSingle();

  if (error || !data) {
    return null;
  }

  const createdAtMs = data.created_at
    ? new Date(data.created_at).getTime()
    : Date.now();

  // Treat expired sessions as missing (and clean them up).
  if (Date.now() - createdAtMs > RESUMABLE_UPLOAD_TTL_MS) {
    await deleteResumableSession(uploadId);
    return null;
  }

  return {
    uploadUrl: data.upload_url,
    targetFolderId: data.target_folder_id ?? "",
    uploaderUsername: data.uploader_username ?? "",
    mimeType: data.mime_type ?? "application/octet-stream",
    fileName: data.file_name ?? "",
    totalBytes: Number(data.total_bytes ?? 0),
    createdAt: createdAtMs,
  };
};

export const deleteResumableSession = async (uploadId: string) => {
  const supabase = getSupabaseClient();

  const { error } = await supabase
    .from("resumable_uploads")
    .delete()
    .eq("upload_id", uploadId);

  if (error) {
    console.warn("Failed to delete resumable session:", error);
  }
};

/** Best-effort removal of sessions older than the TTL. */
export const cleanupResumableSessions = async () => {
  const supabase = getSupabaseClient();
  const cutoff = new Date(Date.now() - RESUMABLE_UPLOAD_TTL_MS).toISOString();

  const { error } = await supabase
    .from("resumable_uploads")
    .delete()
    .lt("created_at", cutoff);

  if (error) {
    console.warn("Failed to cleanup resumable sessions:", error);
  }
};
