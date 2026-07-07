import crypto from "node:crypto";

/**
 * Mints short-lived Supabase-compatible JWTs so the browser can authenticate
 * to Supabase (PostgREST + Realtime) under the app's own NextAuth identity.
 *
 * SatuBox authenticates users with NextAuth, not Supabase Auth, so the client
 * has no Supabase session and RLS has nothing to key on. This bridges the gap:
 * a NextAuth-authenticated route (see app/api/v2/realtime-token) issues a JWT
 * signed with the project's `SUPABASE_JWT_SECRET`, carrying a `username` claim.
 * RLS policies then scope rows via `auth.jwt() ->> 'username'`.
 *
 * Server-side DB access still uses the service-role key (bypasses RLS); these
 * tokens are only for the browser.
 */

const base64url = (input: string) => Buffer.from(input).toString("base64url");

function signJwtHS256(
  payload: Record<string, unknown>,
  secret: string,
): string {
  const header = { alg: "HS256", typ: "JWT" };
  const encodedHeader = base64url(JSON.stringify(header));
  const encodedPayload = base64url(JSON.stringify(payload));
  const data = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto
    .createHmac("sha256", secret)
    .update(data)
    .digest("base64url");
  return `${data}.${signature}`;
}

export type RealtimeTokenInput = {
  /** Stable subject — the user's UUID (users.id). */
  sub: string;
  /** Custom claim RLS policies scope on. */
  username: string;
  ttlSeconds?: number;
};

export function mintRealtimeToken({
  sub,
  username,
  ttlSeconds = 3600,
}: RealtimeTokenInput): { token: string; expiresAt: number } {
  const secret = process.env.SUPABASE_JWT_SECRET;
  if (!secret) {
    throw new Error("SUPABASE_JWT_SECRET is not set");
  }

  const now = Math.floor(Date.now() / 1000);
  const exp = now + ttlSeconds;

  const token = signJwtHS256(
    {
      aud: "authenticated",
      role: "authenticated",
      sub,
      username,
      iat: now,
      exp,
    },
    secret,
  );

  return { token, expiresAt: exp * 1000 };
}
