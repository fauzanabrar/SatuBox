import { NextRequest } from "next/server";
import { badRequestResponse } from "./response-helpers";

/**
 * Validation result type
 */
export type ValidationResult<T> =
  | { success: true; data: T }
  | { success: false; error: string; field?: string };

/**
 * Validate that required fields are present in an object
 */
export function validateRequired<T extends Record<string, any>>(
  data: T,
  fields: (keyof T)[],
): ValidationResult<T> {
  for (const field of fields) {
    if (
      data[field] === undefined ||
      data[field] === null ||
      data[field] === ""
    ) {
      return {
        success: false,
        error: `Field '${String(field)}' is required`,
        field: String(field),
      };
    }
  }
  return { success: true, data };
}

/**
 * Validate email format
 */
export function validateEmail(email: string): boolean {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

/**
 * Validate username format (alphanumeric, underscores, hyphens)
 */
export function validateUsername(username: string): boolean {
  const usernameRegex = /^[a-zA-Z0-9_-]{3,20}$/;
  return usernameRegex.test(username);
}

/**
 * Validate that a string is not empty
 */
export function validateNotEmpty(value: string): boolean {
  return value.trim().length > 0;
}

/**
 * Validate that a number is within a range
 */
export function validateNumberRange(
  value: number,
  min?: number,
  max?: number,
): boolean {
  if (min !== undefined && value < min) return false;
  if (max !== undefined && value > max) return false;
  return true;
}

/**
 * Validate that a string length is within a range
 */
export function validateStringLength(
  value: string,
  min?: number,
  max?: number,
): boolean {
  const length = value.length;
  if (min !== undefined && length < min) return false;
  if (max !== undefined && length > max) return false;
  return true;
}

/**
 * Validate an array has elements
 */
export function validateArrayNotEmpty<T>(arr: T[]): boolean {
  return Array.isArray(arr) && arr.length > 0;
}

/**
 * Parse and validate JSON body from request
 */
export async function parseAndValidateBody<T>(
  request: NextRequest,
  requiredFields: string[] = [],
): Promise<ValidationResult<T>> {
  try {
    const body = await request.json();

    if (requiredFields.length > 0) {
      const validation = validateRequired(body, requiredFields);
      if (!validation.success) {
        return validation;
      }
    }

    return { success: true, data: body as T };
  } catch (error) {
    return {
      success: false,
      error: "Invalid JSON body",
    };
  }
}

/**
 * Validate query parameters
 */
export function validateQueryParam(
  searchParams: URLSearchParams,
  param: string,
  required: boolean = true,
): ValidationResult<string> {
  const value = searchParams.get(param);

  if (required && !value) {
    return {
      success: false,
      error: `Query parameter '${param}' is required`,
      field: param,
    };
  }

  return { success: true, data: value || "" };
}

/**
 * Create a validation error response
 */
export function validationErrorResponse(error: string, field?: string) {
  return badRequestResponse(
    field ? `${field}: ${error}` : error,
    "Validation Error",
  );
}
