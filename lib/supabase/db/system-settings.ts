import { createClient } from "@supabase/supabase-js";

type SystemSettingKey =
  | "google_oauth_refresh_token"
  | "google_oauth_client_id"
  | "google_oauth_client_secret";

export type SystemSettingData = {
  key: string;
  value: string;
  description?: string;
  updated_at?: string;
};

// Create a server-side Supabase client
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

// Cache settings in memory to avoid hitting database on every request
const settingsCache = new Map<string, { value: string; cachedAt: number }>();
const CACHE_TTL = 60 * 1000; // 1 minute

export const getSystemSetting = async (
  key: SystemSettingKey,
  fallbackEnv?: string,
): Promise<string | null> => {
  // Check cache first
  const cached = settingsCache.get(key);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL) {
    return cached.value || null;
  }

  try {
    const supabase = getSupabaseClient();

    const { data, error } = await supabase
      .from("system_settings")
      .select("value")
      .eq("key", key)
      .single();

    if (error) {
      console.debug(
        `Failed to get system setting ${key} from DB:`,
        error.message,
      );
      // Fallback to env variable if database fails
      const envValue = fallbackEnv
        ? process.env[fallbackEnv]?.trim() || null
        : null;
      if (envValue) {
        settingsCache.set(key, { value: envValue, cachedAt: Date.now() });
      }
      return envValue;
    }

    const value = data?.value?.trim() || "";

    // Cache the result
    settingsCache.set(key, { value, cachedAt: Date.now() });

    // If empty in DB, try env variable as fallback
    if (!value && fallbackEnv) {
      const envValue = process.env[fallbackEnv]?.trim() || null;
      if (envValue) {
        settingsCache.set(key, { value: envValue, cachedAt: Date.now() });
      }
      return envValue;
    }

    return value || null;
  } catch (error) {
    console.debug(
      `Exception reading system setting ${key}:`,
      error instanceof Error ? error.message : error,
    );
    // On exception, try env variable
    const envValue = fallbackEnv
      ? process.env[fallbackEnv]?.trim() || null
      : null;
    if (envValue) {
      settingsCache.set(key, { value: envValue, cachedAt: Date.now() });
    }
    return envValue;
  }
};

export const updateSystemSetting = async (
  key: SystemSettingKey,
  value: string,
): Promise<void> => {
  const supabase = getSupabaseClient();

  const { error } = await supabase
    .from("system_settings")
    .update({
      value,
      updated_at: new Date().toISOString(),
    })
    .eq("key", key);

  if (error) {
    console.error(`Failed to update system setting ${key}:`, error);
    throw error;
  }

  // Clear cache for this key - the next request will fetch fresh settings
  settingsCache.delete(key);
};

export const getAllSystemSettings = async (): Promise<
  Record<string, SystemSettingData>
> => {
  const supabase = getSupabaseClient();

  const { data, error } = await supabase
    .from("system_settings")
    .select("key, value, description, updated_at");

  if (error) {
    console.error("Failed to get all system settings:", error);
    throw error;
  }

  const settings: Record<string, SystemSettingData> = {};
  data?.forEach((row) => {
    settings[row.key] = {
      key: row.key,
      value: row.value || "",
      description: row.description,
      updated_at: row.updated_at,
    };
  });

  return settings;
};

// Clear cache manually if needed
export const clearSettingsCache = () => {
  settingsCache.clear();
};
