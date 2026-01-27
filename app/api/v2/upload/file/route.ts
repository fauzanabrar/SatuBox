/**
 * Direct file upload endpoint (API Key authenticated)
 * POST /api/v2/upload/file
 *
 * Multipart upload: multipart/form-data with file fields
 * Resumable upload: Set ?resumable=true to get Google Drive resumable session
 */

import { NextRequest, NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/middleware";
import {
  successResponse,
  badRequestResponse,
  unauthorizedResponse,
  errorResponse,
} from "@/lib/api/response-helpers";
import { validateRequired, validateNumberRange } from "@/lib/api/validation";
import driveServices from "@/services/driveServices";
import userServices from "@/services/userServices";
import { deleteCache } from "@/lib/node-cache";
import { randomUUID } from "node:crypto";
import Busboy from "busboy";
import { Transform } from "node:stream";
import type { MiddlewareContext } from "@/lib/api/middleware";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_FILE_SIZE = 10 * 1024 * 1024 * 1024; // 10GB

const createByteCounter = () => {
  let bytes = 0;
  const counter = new Transform({
    transform(chunk, _encoding, callback) {
      bytes += chunk.length;
      callback(null, chunk);
    },
  });
  return { counter, getBytes: () => bytes };
};

/**
 * Handle direct multipart file upload
 */
async function handleFileUpload(
  request: NextRequest,
  targetFolderId: string,
  username: string,
) {
  const contentType = request.headers.get("content-type") ?? "";

  if (!contentType.includes("multipart/form-data")) {
    throw new Error("Content-Type must be multipart/form-data");
  }

  if (!request.body) {
    throw new Error("Missing request body");
  }

  // Get user to check storage limits
  const user = await userServices.getByUsername(username);
  if (!user) {
    throw new Error("User not found");
  }

  const uploads: Promise<{ id: string; size: number; name: string }>[] = [];
  let fileCount = 0;

  const busboy = Busboy({
    headers: {
      "content-type": contentType,
    },
  });

  return new Promise((resolve, reject) => {
    busboy.on(
      "file",
      (_fieldname, file, info: { filename: string; mimeType: string }) => {
        const filename = info.filename?.trim();
        if (!filename) {
          file.resume();
          return;
        }

        fileCount += 1;
        const { counter, getBytes } = createByteCounter();
        file.pipe(counter);

        const uploadPromise = driveServices
          .addFile(
            {
              name: filename,
              mimeType: info.mimeType || "application/octet-stream",
              content: counter,
            },
            targetFolderId,
          )
          .then(async (uploaded) => {
            const sizeFromDrive = uploaded?.size
              ? Number(uploaded.size)
              : getBytes();

            // Check storage limits
            const currentUser = await userServices.getByUsername(username);
            if (
              currentUser.storage_used_bytes + sizeFromDrive >
              currentUser.storage_limit_bytes
            ) {
              // Clean up uploaded file
              try {
                await driveServices.deleteFileOrFolder(uploaded.id);
              } catch (e) {
                console.warn("Failed to cleanup oversized file:", e);
              }
              throw new Error("Storage limit exceeded");
            }

            // Increment storage
            await userServices.incrementStorageUsed(username, sizeFromDrive);
            deleteCache(targetFolderId);

            return {
              id: uploaded.id,
              size: sizeFromDrive,
              name: filename,
            };
          })
          .catch((error) => {
            file.resume();
            throw error;
          });

        uploads.push(uploadPromise);
      },
    );

    busboy.on("error", (error) => {
      reject(error);
    });

    busboy.on("close", async () => {
      if (fileCount === 0) {
        reject(new Error("No files uploaded"));
        return;
      }

      try {
        const results = await Promise.all(uploads);
        resolve(results);
      } catch (error) {
        reject(error);
      }
    });

    request.body.pipe(busboy);
  });
}

/**
 * Handle resumable upload session creation
 */
async function handleResumableSession(
  request: NextRequest,
  targetFolderId: string,
) {
  const body = await request.json();
  const { fileName, mimeType, totalBytes } = body;

  if (!validateRequired(fileName)) {
    throw new Error("fileName is required");
  }

  if (!validateRequired(mimeType)) {
    throw new Error("mimeType is required");
  }

  if (!validateNumberRange(totalBytes, 1, MAX_FILE_SIZE)) {
    throw new Error(`totalBytes must be between 1 and ${MAX_FILE_SIZE} bytes`);
  }

  // Create resumable session with Google Drive
  const uploadUrl = await driveServices.createResumableSession(
    fileName,
    mimeType,
    totalBytes,
    targetFolderId,
  );

  return {
    uploadUrl,
    uploadId: randomUUID(),
  };
}

/**
 * POST /api/v2/upload/file - Direct file upload (API key auth)
 */
async function handlePost(request: NextRequest, context: MiddlewareContext) {
  const user = context.session;
  if (!user) return unauthorizedResponse();

  try {
    const { searchParams } = new URL(request.url);
    const folderId = searchParams.get("folderId");
    const isResumable = searchParams.get("resumable") === "true";

    if (!validateRequired(folderId)) {
      return badRequestResponse("folderId query parameter is required");
    }

    // Verify user can access folder
    const ancestors = await driveServices.reversedParentsFolder(folderId);
    const canAccess = ancestors.some(
      (a) => a.id === (process.env.SHARED_FOLDER_ID_DRIVE || user.username),
    );

    if (!canAccess && user.role !== "admin") {
      return unauthorizedResponse("Cannot access this folder");
    }

    let result;

    if (isResumable) {
      result = await handleResumableSession(request, folderId);
    } else {
      const uploadResults = await handleFileUpload(
        request,
        folderId,
        user.username,
      );
      result = {
        files: uploadResults,
        count: uploadResults.length,
      };
    }

    return successResponse(result, "Upload successful", 201);
  } catch (error) {
    console.error("Upload error:", error);
    return errorResponse(error, 400, "Upload failed");
  }
}

export const POST = apiRoute(handlePost);
