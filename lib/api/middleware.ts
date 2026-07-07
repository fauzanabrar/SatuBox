import { NextRequest, NextResponse } from "next/server";
import { getUserSession } from "@/lib/next-auth/user-session";
import { unauthorizedResponse, errorResponse } from "./response-helpers";
import {
  getApiKeyByHash,
  updateApiKeyLastUsed,
} from "@/lib/supabase/db/api-keys";
import userServices from "@/services/userServices";
import { getUserById } from "@/lib/supabase/db/users";
import { rateLimit } from "@/lib/rate-limit";
import crypto from "node:crypto";
import type { UserSession } from "@/types/api/auth";

const API_KEY_RATE_LIMIT_WINDOW_MS =
  Number(process.env.API_KEY_RATE_LIMIT_WINDOW_MS) || 60_000;
const API_KEY_RATE_LIMIT_MAX =
  Number(process.env.API_KEY_RATE_LIMIT_MAX) || 120;

// Throttle `last_used_at` writes so we don't hit the DB on every request.
const LAST_USED_THROTTLE_MS = 60_000;
const lastUsedWrites = new Map<string, number>();

/**
 * Middleware context with user session and params
 * Note: Named differently from Next.js's internal RouteContext to avoid conflicts
 */
export type MiddlewareContext = {
  params?: any;
  session?: UserSession;
  /** API-key scope string (space/comma separated), set by withApiKey. */
  apiScope?: string;
};

/**
 * Internal middleware handler type
 */
type InternalHandler<T = any> = (
  request: NextRequest,
  context: MiddlewareContext,
) => Promise<NextResponse<any>>;

/**
 * Next.js route handler type (matches framework expectations)
 */
type NextRouteHandler<T = any> = (
  request: NextRequest,
  context: { params: Promise<any> },
) => Promise<NextResponse<any>>;

/**
 * Scope check for API keys. Full-access tokens (including the legacy default
 * `upload:all`) grant everything; otherwise a granular token like `read`,
 * `write`, or `delete` (or the namespaced `objects:read` form) must be present.
 */
const FULL_ACCESS_SCOPES = new Set(["*", "all", "objects:*", "upload:all"]);

export function hasScope(
  granted: string | undefined | null,
  required: string,
): boolean {
  if (!granted) return false;
  const tokens = granted
    .split(/[\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.some((t) => FULL_ACCESS_SCOPES.has(t))) return true;
  const namespaced = required.includes(":") ? required : `objects:${required}`;
  return tokens.some((t) => t === required || t === namespaced);
}

/**
 * Require authentication middleware
 * Checks if user is authenticated before allowing access to route
 */
export function withAuth<T = any>(
  handler: InternalHandler<T>,
): InternalHandler<T> {
  return async (request: NextRequest, context: MiddlewareContext = {}) => {
    const session = await getUserSession();

    if (!session) {
      return unauthorizedResponse();
    }

    context.session = session;
    return handler(request, context);
  };
}

/**
 * Require admin role middleware
 * Checks if user has admin role before allowing access
 */
export function withAdminRole<T = any>(
  handler: InternalHandler<T>,
): InternalHandler<T> {
  return withAuth(async (request: NextRequest, context: MiddlewareContext) => {
    if (context.session?.role !== "admin") {
      return NextResponse.json(
        {
          status: 403,
          message: "Forbidden",
          error: "Admin access required",
        },
        { status: 403 },
      );
    }

    return handler(request, context);
  });
}

/**
 * API key authentication middleware
 * Extracts API key from Authorization: Bearer <key> or X-API-Key header
 * and resolves to user session
 */
export function withApiKey<T = any>(
  handler: InternalHandler<T>,
): InternalHandler<T> {
  return async (request: NextRequest, context: MiddlewareContext = {}) => {
    // Extract API key from headers
    const authHeader = request.headers.get("authorization") || "";
    const xApiKey = request.headers.get("x-api-key");

    let apiKey: string | null = null;

    if (authHeader.startsWith("Bearer ")) {
      apiKey = authHeader.slice(7);
    } else if (xApiKey) {
      apiKey = xApiKey;
    }

    if (!apiKey) {
      return unauthorizedResponse("Missing API key");
    }

    try {
      // Hash API key
      const keyHash = crypto.createHash("sha256").update(apiKey).digest("hex");

      // Look up in database
      const storedKey = await getApiKeyByHash(keyHash);
      if (!storedKey) {
        return unauthorizedResponse("Invalid API key");
      }

      // Per-key rate limit (independent of the per-IP proxy limiter).
      const rl = rateLimit(`apikey:${keyHash}`, {
        windowMs: API_KEY_RATE_LIMIT_WINDOW_MS,
        max: API_KEY_RATE_LIMIT_MAX,
      });
      if (!rl.allowed) {
        const retryAfter = Math.max(
          1,
          Math.ceil((rl.resetAt - Date.now()) / 1000),
        );
        return NextResponse.json(
          {
            status: 429,
            message: "Too many requests",
            error: "Rate limit exceeded",
          },
          {
            status: 429,
            headers: {
              "Retry-After": retryAfter.toString(),
              "X-RateLimit-Limit": rl.limit.toString(),
              "X-RateLimit-Remaining": rl.remaining.toString(),
              "X-RateLimit-Reset": Math.ceil(rl.resetAt / 1000).toString(),
            },
          },
        );
      }

      // Resolve the key's user with an indexed lookup (not a full-table scan).
      const user = await getUserById(storedKey.user_id);
      if (!user) {
        return unauthorizedResponse("User not found");
      }

      // Update last_used_at at most once per minute per key (fire and forget).
      const nowMs = Date.now();
      if (nowMs - (lastUsedWrites.get(keyHash) ?? 0) > LAST_USED_THROTTLE_MS) {
        lastUsedWrites.set(keyHash, nowMs);
        updateApiKeyLastUsed(keyHash).catch((err) =>
          console.warn("Failed to update API key last used:", err),
        );
      }

      // Create session context
      context.session = {
        id: user.id || "",
        name: user.name,
        username: user.username,
        image: "",
        role: user.role,
      } as UserSession;
      context.apiScope = storedKey.scope;

      return handler(request, context);
    } catch (error) {
      console.error("API key authentication error:", error);
      return errorResponse(error, 401, "Authentication failed");
    }
  };
}

/**
 * Error handling middleware
 * Wraps handler in try-catch and returns standardized error response
 */
export function withErrorHandler<T = any>(
  handler: InternalHandler<T>,
): InternalHandler<T> {
  return async (request: NextRequest, context: MiddlewareContext = {}) => {
    try {
      return await handler(request, context);
    } catch (error) {
      console.error("Route error:", error);
      return errorResponse(error);
    }
  };
}

/**
 * Compose multiple middleware functions
 */
export function composeMiddleware<T = any>(
  ...middlewares: ((handler: InternalHandler<T>) => InternalHandler<T>)[]
): (handler: InternalHandler<T>) => InternalHandler<T> {
  return (handler: InternalHandler<T>) => {
    return middlewares.reduceRight(
      (acc, middleware) => middleware(acc),
      handler,
    );
  };
}

/**
 * Create a protected route with authentication and error handling
 */
export function protectedRoute<T = any>(
  handler: InternalHandler<T>,
): NextRouteHandler<T> {
  const wrappedHandler = composeMiddleware(withErrorHandler, withAuth)(handler);

  return async (
    request: NextRequest,
    context: { params: Promise<any> },
  ): Promise<NextResponse<T>> => {
    const middlewareContext: MiddlewareContext = {
      params: await context.params,
    };
    return wrappedHandler(request, middlewareContext);
  };
}

/**
 * Create an admin-only route
 */
export function adminRoute<T = any>(
  handler: InternalHandler<T>,
): NextRouteHandler<T> {
  const wrappedHandler = composeMiddleware(
    withErrorHandler,
    withAdminRole,
  )(handler);

  return async (
    request: NextRequest,
    context: { params: Promise<any> },
  ): Promise<NextResponse<T>> => {
    const middlewareContext: MiddlewareContext = {
      params: await context.params,
    };
    return wrappedHandler(request, middlewareContext);
  };
}

/**
 * Create an API key protected route
 */
export function apiRoute<T = any>(
  handler: InternalHandler<T>,
): NextRouteHandler<T> {
  const wrappedHandler = composeMiddleware(
    withErrorHandler,
    withApiKey,
  )(handler);

  return async (
    request: NextRequest,
    context: { params: Promise<any> },
  ): Promise<NextResponse<T>> => {
    const middlewareContext: MiddlewareContext = {
      params: await context.params,
    };
    return wrappedHandler(request, middlewareContext);
  };
}
