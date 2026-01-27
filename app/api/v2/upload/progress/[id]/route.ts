/**
 * Upload progress polling endpoint
 * GET /api/v2/upload/progress/[id]
 *
 * Returns current upload progress and status
 */

import { NextRequest } from "next/server";
import { apiRoute } from "@/lib/api/middleware";
import {
  successResponse,
  badRequestResponse,
  notFoundResponse,
  unauthorizedResponse,
  errorResponse,
} from "@/lib/api/response-helpers";
import {
  getUploadProgress,
  type UploadProgress,
} from "@/lib/supabase/db/upload-progress";
import type { MiddlewareContext } from "@/lib/api/middleware";

export const runtime = "nodejs";

type RouteParams = {
  id: string[];
};

type ParamsType = {
  params: Promise<RouteParams>;
};

/**
 * GET /api/v2/upload/progress/[id] - Get upload progress
 */
async function handleGet(request: NextRequest, context: MiddlewareContext) {
  const user = context.session;
  if (!user) return unauthorizedResponse();

  try {
    const params = context.params as RouteParams | undefined;
    const uploadId = params?.id?.[0];

    if (!uploadId) {
      return badRequestResponse("Upload ID is required");
    }

    // Get progress from database
    const progress = await getUploadProgress(uploadId);

    if (!progress) {
      return notFoundResponse("Upload not found");
    }

    // Calculate percentage
    const percentage =
      progress.total_bytes && progress.total_bytes > 0
        ? Math.round((progress.uploaded_bytes / progress.total_bytes) * 100)
        : progress.state === "completed"
          ? 100
          : 0;

    return successResponse(
      {
        uploadId,
        state: progress.state,
        fileName: progress.file_name,
        fileId: progress.file_id,
        uploadedBytes: progress.uploaded_bytes,
        totalBytes: progress.total_bytes,
        percentage,
        error: progress.error,
        createdAt: progress.created_at,
        updatedAt: progress.updated_at,
      },
      "Progress retrieved successfully",
    );
  } catch (error) {
    console.error("Progress retrieval error:", error);
    return errorResponse(error, 500, "Failed to retrieve progress");
  }
}

export const GET = apiRoute(handleGet);
