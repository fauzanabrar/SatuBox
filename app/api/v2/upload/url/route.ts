/**
 * URL file upload endpoint (queues background job)
 * POST /api/v2/upload/url
 *
 * Accepts a file URL and queues it for background processing
 * Returns uploadId to poll progress
 */

import { NextRequest } from "next/server";
import { apiRoute } from "@/lib/api/middleware";
import {
  successResponse,
  badRequestResponse,
  unauthorizedResponse,
  errorResponse,
} from "@/lib/api/response-helpers";
import {
  getUrlUploadQueue,
  type UrlUploadJobData,
} from "@/lib/queue/url-upload";
import { createUploadProgress } from "@/lib/supabase/db/upload-progress";
import { randomUUID } from "node:crypto";
import type { MiddlewareContext } from "@/lib/api/middleware";

export const runtime = "nodejs";

const MAX_URL_LENGTH = 2048;

/**
 * Validate URL format
 */
function isValidUrl(url: string): boolean {
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
}

/**
 * POST /api/v2/upload/url - Queue URL for background upload
 */
async function handlePost(request: NextRequest, context: MiddlewareContext) {
  const user = context.session;
  if (!user) return unauthorizedResponse();

  try {
    const body = await request.json();
    const { url, fileName, folderId } = body;

    // Validate inputs
    if (!url || typeof url !== "string" || url.trim() === "") {
      return badRequestResponse("url is required");
    }

    if (!folderId || typeof folderId !== "string" || folderId.trim() === "") {
      return badRequestResponse("folderId is required");
    }

    if (url.length < 1 || url.length > MAX_URL_LENGTH) {
      return badRequestResponse(
        `URL must not exceed ${MAX_URL_LENGTH} characters`,
      );
    }

    if (!isValidUrl(url)) {
      return badRequestResponse("Invalid URL format");
    }

    if (fileName && typeof fileName !== "string") {
      return badRequestResponse("fileName must be a string");
    }

    // Create upload job
    const uploadId = randomUUID();
    const queue = getUrlUploadQueue();

    const jobData: UrlUploadJobData = {
      url,
      fileName: fileName || undefined,
      targetFolderId: folderId,
      uploaderUsername: user.username,
      storageOwnerUsername: user.username, // Same user for API uploads
    };

    // Add to queue
    const job = await queue.add("url-upload", jobData, {
      jobId: uploadId,
      attempts: 3,
      backoff: {
        type: "exponential",
        delay: 2000,
      },
    });

    // Create progress record
    await createUploadProgress(uploadId, "queued", {
      uploaderUsername: user.username,
      storageOwnerUsername: user.username,
      targetFolderId: folderId,
    });

    return successResponse(
      {
        uploadId,
        url,
        status: "queued",
      },
      "Upload queued successfully",
      202,
    );
  } catch (error) {
    console.error("URL upload queue error:", error);
    return errorResponse(error, 500, "Failed to queue upload");
  }
}

export const POST = apiRoute(handlePost);
