/**
 * Issues a short-lived Supabase JWT for the signed-in (NextAuth) user so the
 * browser can subscribe to Realtime / read RLS-scoped rows as themselves.
 * GET /api/v2/realtime-token  (session-authenticated)
 */

import { NextRequest } from "next/server";
import { protectedRoute } from "@/lib/api/middleware";
import {
  successResponse,
  unauthorizedResponse,
  errorResponse,
} from "@/lib/api/response-helpers";
import { getUserByUsernameWithId } from "@/lib/supabase/db/users";
import { mintRealtimeToken } from "@/lib/supabase/realtime-jwt";
import type { MiddlewareContext } from "@/lib/api/middleware";

export const runtime = "nodejs";

async function handleGet(_request: NextRequest, context: MiddlewareContext) {
  const user = context.session;
  if (!user) return unauthorizedResponse();

  try {
    const dbUser = await getUserByUsernameWithId(user.username);
    if (!dbUser || !dbUser.id) {
      return unauthorizedResponse("User not found");
    }

    const { token, expiresAt } = mintRealtimeToken({
      sub: dbUser.id,
      username: user.username,
    });

    return successResponse({ token, expiresAt }, "Realtime token issued");
  } catch (error) {
    console.error("Failed to issue realtime token:", error);
    return errorResponse(error, 500, "Failed to issue realtime token");
  }
}

export const GET = protectedRoute(handleGet);
