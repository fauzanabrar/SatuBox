import { NextResponse } from "next/server";
import { getErrorMessage } from "@/lib/utils";

/**
 * Standard API response format
 */
interface ApiResponse<T = any> {
  status: number;
  message: string;
  data?: T;
  error?: string;
}

/**
 * Create a success response
 * @param data - Response data
 * @param message - Success message
 * @param statusCode - HTTP status code (default 200)
 */
export function successResponse<T>(
  data?: T,
  message: string = "success",
  statusCode: number = 200,
): NextResponse<ApiResponse<T>> {
  return NextResponse.json(
    {
      status: statusCode,
      message,
      ...(data && { data }),
    },
    { status: statusCode },
  );
}

/**
 * Create an error response
 * @param error - Error message or Error object
 * @param statusCode - HTTP status code (default 500)
 * @param message - Custom message (defaults to "error")
 */
export function errorResponse(
  error: unknown,
  statusCode: number = 500,
  message: string = "error",
): NextResponse<ApiResponse> {
  const errorMessage = getErrorMessage(error);

  return NextResponse.json(
    {
      status: statusCode,
      message,
      error: errorMessage,
    },
    { status: statusCode },
  );
}

/**
 * Create a bad request error response (400)
 */
export function badRequestResponse(
  error: unknown,
  message: string = "Bad Request",
): NextResponse<ApiResponse> {
  return errorResponse(error, 400, message);
}

/**
 * Create an unauthorized error response (401)
 */
export function unauthorizedResponse(
  error?: unknown,
  message: string = "Unauthorized",
): NextResponse<ApiResponse> {
  return errorResponse(error || "Not authenticated", 401, message);
}

/**
 * Create a not found error response (404)
 */
export function notFoundResponse(
  error?: unknown,
  message: string = "Not Found",
): NextResponse<ApiResponse> {
  return errorResponse(error || "Resource not found", 404, message);
}

/**
 * Wrap async route handler with automatic error handling
 */
export async function withErrorHandler<T>(
  handler: () => Promise<NextResponse<T>>,
): Promise<NextResponse<T>> {
  try {
    return await handler();
  } catch (error) {
    return errorResponse(error) as NextResponse<T>;
  }
}
