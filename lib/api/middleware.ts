import { NextRequest, NextResponse } from "next/server";
import { getUserSession } from "@/lib/next-auth/user-session";
import { unauthorizedResponse, errorResponse } from "./response-helpers";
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
