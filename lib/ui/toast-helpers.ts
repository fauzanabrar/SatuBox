import { UseToastType } from "@/components/ui/use-toast";

export type ToastVariant = "success" | "destructive" | "warning" | "default";

/**
 * Show a success toast with standard duration
 */
export function showSuccessToast(
  toast: UseToastType["toast"],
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
  toast: UseToastType["toast"],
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
  toast: UseToastType["toast"],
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
  toastFn: UseToastType["toast"],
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
