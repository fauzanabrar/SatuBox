import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Browser Supabase client authenticated with the app's minted JWT (see
 * lib/supabase/realtime-jwt.ts + /api/v2/realtime-token). Used for Realtime
 * subscriptions and RLS-scoped reads. Returns null when realtime isn't
 * configured so callers can silently fall back to polling.
 *
 * The minted token is cached until shortly before it expires, so repeated
 * calls (and multiple hooks) share a single client + websocket instead of
 * hitting the token endpoint and opening a new socket every time.
 */

const REFRESH_SKEW_MS = 60_000;

let cache: {
  client: SupabaseClient;
  token: string;
  expiresAt: number;
} | null = null;

async function mintToken(): Promise<{
  token: string;
  expiresAt: number;
} | null> {
  try {
    const res = await fetch("/api/v2/realtime-token");
    const data = await res.json();
    if (data?.status === 200 && data?.data?.token) {
      return {
        token: data.data.token as string,
        expiresAt:
          typeof data.data.expiresAt === "number"
            ? data.data.expiresAt
            : Date.now() + 55 * 60 * 1000,
      };
    }
    return null;
  } catch {
    return null;
  }
}

/** @deprecated prefer getRealtimeClient(); kept for callers needing the raw token. */
export async function fetchRealtimeToken(): Promise<string | null> {
  const minted = await mintToken();
  return minted?.token ?? null;
}

export async function getRealtimeClient(): Promise<SupabaseClient | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;

  // Reuse the cached client while its token is still comfortably valid.
  if (cache && Date.now() < cache.expiresAt - REFRESH_SKEW_MS) {
    return cache.client;
  }

  const minted = await mintToken();
  if (!minted) return cache?.client ?? null;

  const client = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${minted.token}` } },
    realtime: { params: { eventsPerSecond: 5 } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Authorize the Realtime socket so RLS policies apply to the subscription.
  client.realtime.setAuth(minted.token);

  cache = { client, token: minted.token, expiresAt: minted.expiresAt };
  return client;
}
