"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getRealtimeClient } from "@/lib/supabase/realtime";

/**
 * Live list of the current user's stored objects.
 *
 * Reads the `objects` table directly from the browser using the minted
 * Supabase JWT (see lib/supabase/realtime.ts). RLS scopes rows to the owner,
 * so no server endpoint is needed — this is the payoff of the identity bridge.
 * Any INSERT/UPDATE/DELETE on the user's objects triggers a refetch.
 */

export type BrowserObject = {
  object_key: string;
  size_bytes: number;
  content_type: string | null;
  etag: string | null;
  updated_at: string;
};

const SAFE_COLUMNS = "object_key,size_bytes,content_type,etag,updated_at";

export function useObjects() {
  const [objects, setObjects] = useState<BrowserObject[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const clientRef = useRef<any>(null);

  const refresh = useCallback(async () => {
    try {
      const client = clientRef.current ?? (await getRealtimeClient());
      clientRef.current = client;
      if (!client) {
        setError("Realtime/Supabase is not configured");
        setLoading(false);
        return;
      }

      const { data, error: queryError } = await client
        .from("objects")
        .select(SAFE_COLUMNS)
        .order("object_key", { ascending: true });

      if (queryError) throw queryError;

      setObjects((data as BrowserObject[]) ?? []);
      setError(null);
    } catch (e: any) {
      setError(e?.message ?? "Failed to load objects");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    let channel: { unsubscribe: () => void } | null = null;

    (async () => {
      await refresh();
      const client = clientRef.current;
      if (!client || cancelled) return;

      channel = client
        .channel("objects_changes")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "objects" },
          () => refresh(),
        )
        .subscribe((status: string) => {
          if (status === "SUBSCRIBED") setLive(true);
        });
    })();

    return () => {
      cancelled = true;
      setLive(false);
      if (channel) {
        try {
          channel.unsubscribe();
        } catch {
          // ignore teardown errors
        }
      }
    };
  }, [refresh]);

  return { objects, loading, error, live, refresh };
}
