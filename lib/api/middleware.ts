import { NextRequest, NextResponse } from "next/server";
import { getUserSession } from "@/lib/next-auth/user-session";
import { unauthorizedResponse, errorResponse } from "./response-helpers";
import {
  getApiKeyByHash,
  updateApiKeyLastUsed,
} from "@/lib/supabase/db/api-keys";
import userServices from "@/services/userServices";
import { getUsersWithId } from "@/lib/supabase/db/users";
import type { UserSession } from "@/types/api/auth";

/**
 * Middleware context with user session and params
 * Note: Named differently from Next.js's internal RouteContext to avoid conflicts
 */
export type MiddlewareContext = {
  params?: any;
  session?: UserSession;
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
      const crypto = require("crypto");
      const keyHash = crypto.createHash("sha256").update(apiKey).digest("hex");

      // Look up in database
      const storedKey = await getApiKeyByHash(keyHash);
      if (!storedKey) {
        return unauthorizedResponse("Invalid API key");
      }

      // Get user details by ID
      const users = await getUsersWithId();
      const user = users.find((u) => u.id === storedKey.user_id);
      if (!user) {
        return unauthorizedResponse("User not found");
      }

      // Update last used timestamp (fire and forget)
      updateApiKeyLastUsed(keyHash).catch((err) =>
        console.warn("Failed to update API key last used:", err),
      );

      // Create session context
      context.session = {
        id: user.id || "",
        name: user.name,
        username: user.username,
        image: "",
        role: user.role,
      } as UserSession;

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
