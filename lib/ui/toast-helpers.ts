import type React from "react";

export type ToastVariant = "success" | "destructive" | "warning" | "default";

// Minimal toast function type compatible with components/ui/use-toast
export type ToastFn = (args: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  variant?: ToastVariant;
  duration?: number;
}) => void;

/**
 * Show a success toast with standard duration
 */
export function showSuccessToast(
  toast: ToastFn,
  title: string,
  description?: string,
  duration: number = 3000,
) {
  toast({
    variant: "success",
    title,
    ...(description && { description }),
    duration,
  });
}

/**
 * Show an error toast with standard duration
 */
export function showErrorToast(
  toast: ToastFn,
  title: string,
  description?: string,
  duration: number = 5000,
) {
  toast({
    variant: "destructive",
    title,
    ...(description && { description }),
    duration,
  });
}

/**
 * Show a warning toast
 */
export function showWarningToast(
  toast: ToastFn,
  title: string,
  description?: string,
  duration: number = 4000,
) {
  toast({
    variant: "warning",
    title,
    ...(description && { description }),
    duration,
  });
}

/**
 * Handle operation with toast notifications
 */
export async function operationWithToast<T>(
  operation: () => Promise<T>,
  toastFn: ToastFn,
  options: {
    successTitle: string;
    successDescription?: string;
    errorTitle?: string;
    errorDescription?: string;
    successDuration?: number;
    errorDuration?: number;
  },
): Promise<T | null> {
  try {
    const result = await operation();
    showSuccessToast(
      toastFn,
      options.successTitle,
      options.successDescription,
      options.successDuration,
    );
    return result;
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    showErrorToast(
      toastFn,
      options.errorTitle || "Operation failed",
      options.errorDescription || errorMessage,
      options.errorDuration,
    );
    return null;
  }
}
