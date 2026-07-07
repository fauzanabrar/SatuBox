/**
 * API Keys management endpoint
 * POST /api/v2/api-keys - Create new API key
 * GET /api/v2/api-keys - List user's API keys
 * DELETE /api/v2/api-keys/[id] - Revoke API key
 */

import { NextRequest, NextResponse } from "next/server";
import { protectedRoute } from "@/lib/api/middleware";
import {
  successResponse,
  badRequestResponse,
  notFoundResponse,
  unauthorizedResponse,
  errorResponse,
} from "@/lib/api/response-helpers";
import {
  createApiKey,
  listApiKeys,
  deleteApiKey,
  revokeApiKey,
} from "@/lib/supabase/db/api-keys";
import { getUserByUsernameWithId } from "@/lib/supabase/db/users";
import type { MiddlewareContext } from "@/lib/api/middleware";

export const runtime = "nodejs";

/**
 * POST /api/v2/api-keys - Create new API key
 */
async function handlePost(request: NextRequest, context: MiddlewareContext) {
  const user = context.session;
  if (!user) return unauthorizedResponse();

  try {
    const body = await request.json();
    const { name, description, scope } = body;

    if (!name || typeof name !== "string" || name.trim() === "") {
      return badRequestResponse("Key name is required");
    }

    // Optional granular scope (e.g. "read,write" or "read write"); defaults to
    // full access for backward compatibility. See hasScope() in the middleware.
    const resolvedScope =
      typeof scope === "string" && scope.trim() ? scope.trim() : "upload:all";

    // Get user ID from database
    const dbUser = await getUserByUsernameWithId(user.username);
    if (!dbUser || !dbUser.id) {
      return unauthorizedResponse("User not found");
    }

    const result = await createApiKey({
      user_id: dbUser.id,
      name,
      description,
      scope: resolvedScope,
    });

    return successResponse(
      {
        id: result.id,
        key: result.key,
        name,
        scope: resolvedScope,
      },
      "API key created successfully",
      201,
    );
  } catch (error) {
    console.error("Failed to create API key:", error);
    return errorResponse(error, 500, "Failed to create API key");
  }
}

/**
 * GET /api/v2/api-keys - List user's API keys
 */
async function handleGet(request: NextRequest, context: MiddlewareContext) {
  const user = context.session;
  if (!user) return unauthorizedResponse();

  try {
    // Get user ID from database
    const dbUser = await getUserByUsernameWithId(user.username);
    if (!dbUser || !dbUser.id) {
      return unauthorizedResponse("User not found");
    }

    const keys = await listApiKeys(dbUser.id);
    return successResponse(keys, "API keys retrieved successfully");
  } catch (error) {
    console.error("Failed to list API keys:", error);
    return errorResponse(error, 500, "Failed to list API keys");
  }
}

/**
 * DELETE /api/v2/api-keys/[id] - Revoke API key
 */
async function handleDelete(request: NextRequest, context: MiddlewareContext) {
  const user = context.session;
  if (!user) return unauthorizedResponse();

  try {
    const { searchParams } = new URL(request.url);
    const keyId = searchParams.get("id");

    if (!keyId || typeof keyId !== "string" || keyId.trim() === "") {
      return badRequestResponse("API key ID is required");
    }

    await deleteApiKey(keyId);
    return successResponse(null, "API key deleted successfully");
  } catch (error) {
    console.error("Failed to delete API key:", error);
    return errorResponse(error, 500, "Failed to delete API key");
  }
}

export const POST = protectedRoute(handlePost);
export const GET = protectedRoute(handleGet);
export const DELETE = protectedRoute(handleDelete);
