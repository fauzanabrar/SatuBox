import { NextRequest, NextResponse } from "next/server";
import { getUserSession } from "@/lib/next-auth/user-session";
import { unauthorizedResponse, errorResponse } from "./response-helpers";
import type { UserSession } from "@/types/api/auth";

/**
 * Middleware handler type
 */
export type RouteHandler<T = any> = (
  request: NextRequest,
  context: RouteContext,
) => Promise<NextResponse<T>>;

/**
 * Route context with user session and params
 */
export interface RouteContext {
  session?: UserSession;
  params?: any;
}

/**
 * Require authentication middleware
 * Checks if user is authenticated before allowing access to route
 */
export function withAuth<T = any>(handler: RouteHandler<T>): RouteHandler<T> {
  return async (request: NextRequest, context: RouteContext = {}) => {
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
  handler: RouteHandler<T>,
): RouteHandler<T> {
  return withAuth(async (request: NextRequest, context: RouteContext) => {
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
 * Error handling middleware
 * Wraps handler in try-catch and returns standardized error response
 */
export function withErrorHandler<T = any>(
  handler: RouteHandler<T>,
): RouteHandler<T> {
  return async (request: NextRequest, context: RouteContext = {}) => {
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
  ...middlewares: ((handler: RouteHandler<T>) => RouteHandler<T>)[]
): (handler: RouteHandler<T>) => RouteHandler<T> {
  return (handler: RouteHandler<T>) => {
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
  handler: RouteHandler<T>,
): (
  request: NextRequest,
  context?: { params?: any },
) => Promise<NextResponse<T>> {
  const wrappedHandler = composeMiddleware(withErrorHandler, withAuth)(handler);

  return async (request: NextRequest, context?: { params?: any }) => {
    return wrappedHandler(request, context || {});
  };
}

/**
 * Create an admin-only route
 */
export function adminRoute<T = any>(
  handler: RouteHandler<T>,
): (
  request: NextRequest,
  context?: { params?: any },
) => Promise<NextResponse<T>> {
  const wrappedHandler = composeMiddleware(
    withErrorHandler,
    withAdminRole,
  )(handler);

  return async (request: NextRequest, context?: { params?: any }) => {
    return wrappedHandler(request, context || {});
  };
}
