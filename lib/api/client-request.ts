import { getErrorMessage } from "@/lib/utils";

export interface FetchOptions<T = any> {
  method?: "GET" | "POST" | "PUT" | "DELETE" | "PATCH";
  headers?: Record<string, string>;
  body?: T;
  signal?: AbortSignal;
}

export interface ApiRequestOptions<T = any> extends FetchOptions<T> {
  url: string;
  showError?: boolean; // Set to false to suppress error logging
}

/**
 * Make a typed API request with automatic error handling
 */
export async function apiRequest<TResponse = any, TBody = any>(
  options: ApiRequestOptions<TBody>,
): Promise<TResponse> {
  const {
    url,
    method = "GET",
    headers = {},
    body,
    signal,
    showError = true,
  } = options;

  try {
    const response = await fetch(url, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      ...(body && { body: JSON.stringify(body) }),
      signal,
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(
        data?.message || data?.error || `HTTP ${response.status}`,
      );
    }

    return data;
  } catch (error) {
    if (showError) {
      console.error(`API request failed: ${method} ${url}`, error);
    }
    throw error;
  }
}

/**
 * Handle async operation with loading state management
 */
export async function handleAsyncOperation<T>(
  operation: () => Promise<T>,
  options: {
    onSuccess?: (data: T) => void;
    onError?: (error: Error) => void;
    onFinally?: () => void;
  } = {},
): Promise<T | null> {
  try {
    const result = await operation();
    options.onSuccess?.(result);
    return result;
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    options.onError?.(err);
    return null;
  } finally {
    options.onFinally?.();
  }
}

/**
 * Extract error message from fetch response
 */
export async function extractErrorFromResponse(
  response: Response,
): Promise<string> {
  try {
    const data = await response.json();
    return data?.message || data?.error || `HTTP ${response.status}`;
  } catch {
    return `HTTP ${response.status}: ${response.statusText}`;
  }
}
