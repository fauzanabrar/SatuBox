import { NextRequest, NextResponse } from "next/server";
import { FileResponse } from "@/types/api/file";
import { randomUUID } from "node:crypto";
import { deleteCache } from "@/lib/node-cache";
import driveServices from "@/services/driveServices";
import userServices from "@/services/userServices";
import { getDriveAccessToken } from "@/lib/gdrive";
import {
  createResumableSession,
  getStorageStatus,
  parseUploadHeaderNumber,
  type UserAccessContext,
} from "./_shared";
import {
  saveResumableSession,
  getResumableSession,
  deleteResumableSession,
  cleanupResumableSessions,
} from "@/lib/supabase/db/resumable-uploads";

/**
 * POST /api/v2/drive/resumable/<folderId>
 * Opens a Google Drive resumable session and persists it (see
 * lib/supabase/db/resumable-uploads.ts). Returns an uploadId the client uses
 * to PUT chunks via the `chunk` handler below.
 */
export async function handleCreateResumable(
  request: NextRequest,
  targetFolderId: string,
  context: UserAccessContext,
): Promise<NextResponse<FileResponse>> {
  const { name, mimeType, size } = await request.json();
  const trimmedName = typeof name === "string" ? name.trim() : "";
  const contentType =
    typeof mimeType === "string" && mimeType
      ? mimeType
      : "application/octet-stream";
  const totalBytes = Number(size);

  if (!trimmedName) {
    return NextResponse.json({
      status: 400,
      message: "Bad Request! File name is required!",
    });
  }

  if (!Number.isFinite(totalBytes) || totalBytes <= 0) {
    return NextResponse.json({
      status: 400,
      message: "Bad Request! File size is required!",
    });
  }

  try {
    const storage = await getStorageStatus(targetFolderId, context);
    if (!storage) {
      return NextResponse.json(
        {
          status: 403,
          message: "Forbidden",
        },
        { status: 403 },
      );
    }
    if (storage.blocked) {
      return NextResponse.json(
        {
          status: 402,
          message: "Plan expired. Storage exceeds free limit.",
        },
        { status: 402 },
      );
    }

    if (
      storage.limitBytes > 0 &&
      storage.usedBytes + totalBytes > storage.limitBytes
    ) {
      return NextResponse.json(
        {
          status: 413,
          message: "Storage limit exceeded",
        },
        { status: 413 },
      );
    }

    await cleanupResumableSessions();

    const uploadUrl = await createResumableSession(
      trimmedName,
      contentType,
      totalBytes,
      targetFolderId,
    );

    const uploadId = randomUUID();
    await saveResumableSession(uploadId, {
      uploadUrl,
      targetFolderId,
      uploaderUsername: context.userSession.username,
      mimeType: contentType,
      fileName: trimmedName,
      totalBytes,
      createdAt: Date.now(),
    });

    return NextResponse.json({
      status: 200,
      message: "resumable upload created",
      uploadId,
    });
  } catch (error: any) {
    return NextResponse.json(
      {
        status: 500,
        message: "error",
        error: error.message,
      },
      { status: 500 },
    );
  }
}

/**
 * POST /api/v2/drive/chunk/<uploadId>
 * Proxies one byte-range chunk (x-upload-* headers) to the Drive resumable URL.
 */
export async function handleUploadChunk(
  request: NextRequest,
  rawUploadId: string,
  context: UserAccessContext,
): Promise<NextResponse<FileResponse>> {
  const uploadId = rawUploadId?.trim();
  if (!uploadId) {
    return NextResponse.json(
      {
        status: 400,
        message: "Bad Request! Upload id is required!",
      },
      { status: 400 },
    );
  }

  await cleanupResumableSessions();
  const session = await getResumableSession(uploadId);
  if (!session) {
    return NextResponse.json(
      {
        status: 404,
        message: "Upload session not found",
      },
      { status: 404 },
    );
  }

  if (session.uploaderUsername !== context.userSession.username) {
    return NextResponse.json(
      {
        status: 403,
        message: "Forbidden",
      },
      { status: 403 },
    );
  }

  const start = parseUploadHeaderNumber(request.headers.get("x-upload-start"));
  const end = parseUploadHeaderNumber(request.headers.get("x-upload-end"));
  const total = parseUploadHeaderNumber(request.headers.get("x-upload-total"));
  const declaredSize = parseUploadHeaderNumber(
    request.headers.get("x-upload-size"),
  );

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    !Number.isFinite(total)
  ) {
    return NextResponse.json(
      {
        status: 400,
        message: "Bad Request! Invalid upload range headers!",
      },
      { status: 400 },
    );
  }

  if (total !== session.totalBytes) {
    return NextResponse.json(
      {
        status: 400,
        message: "Bad Request! Upload size mismatch!",
      },
      { status: 400 },
    );
  }

  if (start < 0 || end < start || end >= total) {
    return NextResponse.json(
      {
        status: 400,
        message: "Bad Request! Upload range is invalid!",
      },
      { status: 400 },
    );
  }

  const chunkLength = end - start + 1;
  if (Number.isFinite(declaredSize) && declaredSize !== chunkLength) {
    return NextResponse.json(
      {
        status: 400,
        message: "Bad Request! Chunk size mismatch!",
      },
      { status: 400 },
    );
  }

  const bodyStream = request.body;
  if (!bodyStream) {
    return NextResponse.json(
      {
        status: 400,
        message: "Bad Request! Missing upload body!",
      },
      { status: 400 },
    );
  }

  try {
    const accessToken = await getDriveAccessToken();
    const driveResponse = await fetch(session.uploadUrl, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Length": chunkLength.toString(),
        "Content-Range": `bytes ${start}-${end}/${total}`,
        "Content-Type": session.mimeType || "application/octet-stream",
      },
      body: bodyStream,
      duplex: "half",
    } as RequestInit & { duplex: "half" });

    if (driveResponse.status === 308) {
      const range = driveResponse.headers.get("range");
      return NextResponse.json(
        {
          status: 308,
          message: "resume upload",
          range,
        },
        { status: 308 },
      );
    }

    if (!driveResponse.ok) {
      const errorText = await driveResponse.text().catch(() => "");
      return NextResponse.json(
        {
          status: driveResponse.status,
          message: "Failed to upload chunk",
          error: errorText,
        },
        { status: driveResponse.status },
      );
    }

    const uploaded = await driveResponse.json().catch(() => ({}));
    const sizeFromDrive = uploaded?.size ? Number(uploaded.size) : NaN;
    const uploadedSize = Number.isFinite(sizeFromDrive)
      ? sizeFromDrive
      : session.totalBytes;

    const storage = await getStorageStatus(session.targetFolderId, context);
    if (!storage) {
      return NextResponse.json(
        {
          status: 403,
          message: "Forbidden",
        },
        { status: 403 },
      );
    }

    if (storage.blocked) {
      if (uploaded?.id) {
        await driveServices.deleteFile(uploaded.id);
      }
      await deleteResumableSession(uploadId);
      return NextResponse.json(
        {
          status: 402,
          message: "Plan expired. Storage exceeds free limit.",
        },
        { status: 402 },
      );
    }

    if (
      storage.limitBytes > 0 &&
      uploadedSize > 0 &&
      storage.usedBytes + uploadedSize > storage.limitBytes
    ) {
      if (uploaded?.id) {
        await driveServices.deleteFile(uploaded.id);
      }
      await deleteResumableSession(uploadId);
      return NextResponse.json(
        {
          status: 413,
          message: "Storage limit exceeded",
        },
        { status: 413 },
      );
    }

    if (uploadedSize > 0) {
      await userServices.incrementStorageUsage(
        storage.ownerUsername,
        uploadedSize,
      );
    }

    await deleteResumableSession(uploadId);

    // Clear folder cache so new file shows immediately
    if (session.targetFolderId) {
      deleteCache(session.targetFolderId);
    }

    return NextResponse.json({
      status: 200,
      message: "success upload file",
      id: uploaded?.id,
    });
  } catch (error: any) {
    return NextResponse.json(
      {
        status: 500,
        message: "error",
        error: error.message,
      },
      { status: 500 },
    );
  }
}
