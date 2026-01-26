/**
 * Standard API response shape
 */
export interface ApiResponse<T = any> {
  status: number;
  message: string;
  data?: T;
  error?: string;
}

/**
 * Paginated response shape
 */
export interface PaginatedResponse<T> {
  status: number;
  message: string;
  data: T[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
    totalPages: number;
  };
}

/**
 * File/Drive response types
 */
export interface FileResponse {
  status: number;
  message: string;
  data?: {
    id: string;
    name: string;
    mimeType: string;
    size?: number;
    createdTime?: string;
    modifiedTime?: string;
  };
  error?: string;
}

/**
 * User response types
 */
export interface UserListResponse {
  status: number;
  message: string;
  users: Array<{
    id: string;
    username: string;
    name: string;
    role: string;
    email?: string;
  }>;
}

/**
 * Earnings response types
 */
export interface EarningsResponse {
  status: number;
  message: string;
  data: {
    totals: {
      gross: number;
      fee: number;
      net: number;
      reserved: number;
      available: number;
    };
    minWithdrawAmount: number;
    earnings: any[];
    withdrawals: any[];
  };
}

/**
 * Shared folders response types
 */
export interface SharedFoldersResponse {
  status: number;
  message: string;
  data: Array<{
    id: string;
    name: string;
    ownerUsername: string;
  }>;
}

/**
 * Generic success response
 */
export interface SuccessResponse {
  status: number;
  message: string;
}

/**
 * Generic error response
 */
export interface ErrorResponse {
  status: number;
  message: string;
  error: string;
}
