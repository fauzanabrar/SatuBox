/**
 * API Keys database operations
 */

import { createClient } from "@supabase/supabase-js";
import crypto from "crypto";

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
);

export interface ApiKey {
  id: string;
  user_id: string;
  key_hash: string;
  name: string;
  scope: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  description: string | null;
}

export interface ApiKeyCreateInput {
  user_id: string;
  name: string;
  scope?: string;
  description?: string;
}

/**
 * Hash API key for storage
 */
export function hashApiKey(key: string): string {
  return crypto.createHash("sha256").update(key).digest("hex");
}

/**
 * Generate new API key (random hex string)
 */
export function generateApiKey(): string {
  return crypto.randomBytes(32).toString("hex");
}

/**
 * Create new API key
 */
export async function createApiKey(input: ApiKeyCreateInput): Promise<{
  id: string;
  key: string;
  key_hash: string;
}> {
  const key = generateApiKey();
  const keyHash = hashApiKey(key);

  const { data, error } = await supabase
    .from("api_keys")
    .insert({
      user_id: input.user_id,
      key_hash: keyHash,
      name: input.name,
      scope: input.scope || "upload:all",
      description: input.description,
    })
    .select("id")
    .single();

  if (error) {
    throw new Error(`Failed to create API key: ${error.message}`);
  }

  return {
    id: data.id,
    key,
    key_hash: keyHash,
  };
}

/**
 * Get API key by hash
 */
export async function getApiKeyByHash(keyHash: string): Promise<ApiKey | null> {
  const { data, error } = await supabase
    .from("api_keys")
    .select("*")
    .eq("key_hash", keyHash)
    .is("revoked_at", null)
    .single();

  if (error && error.code !== "PGRST116") {
    throw new Error(`Failed to fetch API key: ${error.message}`);
  }

  return data || null;
}

/**
 * List API keys for user
 */
export async function listApiKeys(userId: string): Promise<
  Array<{
    id: string;
    name: string;
    scope: string;
    created_at: string;
    last_used_at: string | null;
    revoked_at: string | null;
    description: string | null;
  }>
> {
  const { data, error } = await supabase
    .from("api_keys")
    .select(
      "id, name, scope, created_at, last_used_at, revoked_at, description",
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (error) {
    throw new Error(`Failed to list API keys: ${error.message}`);
  }

  return data || [];
}

/**
 * Revoke API key
 */
export async function revokeApiKey(keyId: string): Promise<void> {
  const { error } = await supabase
    .from("api_keys")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", keyId);

  if (error) {
    throw new Error(`Failed to revoke API key: ${error.message}`);
  }
}

/**
 * Update last used timestamp
 */
export async function updateApiKeyLastUsed(keyHash: string): Promise<void> {
  const { error } = await supabase
    .from("api_keys")
    .update({ last_used_at: new Date().toISOString() })
    .eq("key_hash", keyHash);

  if (error) {
    console.warn("Failed to update API key last_used_at:", error);
  }
}

/**
 * Delete API key
 */
export async function deleteApiKey(keyId: string): Promise<void> {
  const { error } = await supabase.from("api_keys").delete().eq("id", keyId);

  if (error) {
    throw new Error(`Failed to delete API key: ${error.message}`);
  }
}
