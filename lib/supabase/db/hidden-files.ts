import { createClient } from "../client";

export type HiddenFile = {
  file_id: string;
  username: string;
  hidden_at: string;
  reason?: string;
};

export async function hideFile(fileId: string, username: string, reason?: string) {
  const supabase = createClient();
  
  const { error } = await supabase
    .from("hidden_files")
    .upsert({
      file_id: fileId,
      username: username,
      hidden_at: new Date().toISOString(),
      reason: reason,
    }, {
      onConflict: "file_id,username",
    });

  if (error) {
    console.error("Error hiding file:", error);
    throw new Error(error.message);
  }
}

export async function unhideFile(fileId: string, username: string) {
  const supabase = createClient();
  
  const { error } = await supabase
    .from("hidden_files")
    .delete()
    .eq("file_id", fileId)
    .eq("username", username);

  if (error) {
    console.error("Error unhiding file:", error);
    throw new Error(error.message);
  }
}

export async function getHiddenFilesByUsername(username: string): Promise<string[]> {
  const supabase = createClient();
  
  const { data, error } = await supabase
    .from("hidden_files")
    .select("file_id")
    .eq("username", username);

  if (error) {
    console.error("Error getting hidden files:", error);
    return [];
  }

  return data?.map((row) => row.file_id) || [];
}

export async function isFileHidden(fileId: string, username: string): Promise<boolean> {
  const supabase = createClient();
  
  const { data, error } = await supabase
    .from("hidden_files")
    .select("file_id")
    .eq("file_id", fileId)
    .eq("username", username)
    .single();

  if (error && error.code !== "PGRST116") { // PGRST116 is "not found"
    console.error("Error checking if file is hidden:", error);
  }

  return Boolean(data);
}
