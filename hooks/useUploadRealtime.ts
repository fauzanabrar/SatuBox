"use client";

import { useEffect, useRef } from "react";
import { getRealtimeClient } from "@/lib/supabase/realtime";

/**
 * Subscribes to the current user's `upload_progress` row changes and calls
 * `onChange` on each event. RLS scopes the stream to the user's own rows, so
 * no client-side filter is needed. Best-effort: if realtime can't connect,
 * the hook is a no-op and callers should keep their polling fallback.
 */
export function useUploadRealtime(
  onChange: () => void,
  enabled: boolean = true,
) {
  const callbackRef = useRef(onChange);
  useEffect(() => {
    callbackRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    // Supabase RealtimeChannel; kept loose to avoid importing its types here.
    let channel: { unsubscribe: () => void } | null = null;

    (async () => {
      const client = await getRealtimeClient();
      if (!client || cancelled) return;

      channel = client
        .channel("upload_progress_changes")
        .on(
          "postgres_changes",
          { event: "*", schema: "public", table: "upload_progress" },
          () => callbackRef.current(),
        )
        .subscribe();
    })();

    return () => {
      cancelled = true;
      if (channel) {
        try {
          channel.unsubscribe();
        } catch {
          // ignore teardown errors
        }
      }
    };
  }, [enabled]);
}
