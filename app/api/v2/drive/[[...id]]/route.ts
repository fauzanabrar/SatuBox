import { NextRequest, NextResponse } from "next/server";
import { FileResponse } from "@/types/api/file";
import driveServices from "@/services/driveServices";
import userServices from "@/services/userServices";
import {
  type ParamsType,
  getUserAccessContext,
  canAccessFolder,
  getStorageOwnerUsername,
} from "./_shared";
import { handleGet } from "./_get";
import { handleCreateFolder } from "./_folder";
import { handleFileUpload, handleUrlUpload } from "./_upload";
import { handleCreateResumable, handleUploadChunk } from "./_resumable";

/**
 * Drive route (catch-all). This file is intentionally a thin dispatcher — the
 * per-operation logic lives in the co-located `_*.ts` handler modules. When
 * adding drive operations, add a new handler module and dispatch to it here;
 * do NOT grow this file back into a "god route". See docs/CODEBASE_GUIDE.md.
 *
 * URL shapes: /api/v2/drive/<type>/<id?> where <type> is one of
 * file | url | folder | resumable | chunk (POST), or a folder id / breadcrumb
 * query (GET), or a bare file id (PUT rename, DELETE).
 */

export const runtime = "nodejs";
export const maxDuration = 300;

export async function GET(
  request: NextRequest,
  { params }: ParamsType,
): Promise<NextResponse<FileResponse>> {
  const { id: idParam } = await params;
  return handleGet(request, idParam);
}

export async function POST(
  request: NextRequest,
  { params }: ParamsType,
): Promise<NextResponse<FileResponse>> {
  const { id } = await params;
  const type = id ? id[0] : "";
  const rawFolderId: string = id ? id[1] : "";

  const context = await getUserAccessContext();
  if (!context) {
    return NextResponse.json({
      status: 401,
      message: "Unauthorized",
    });
  }

  const isChunkUpload = type === "chunk";
  const targetFolderId = isChunkUpload
    ? ""
    : rawFolderId || context.rootFolderId;

  if (
    !isChunkUpload &&
    targetFolderId &&
    !(await canAccessFolder(targetFolderId, context))
  ) {
    return NextResponse.json(
      {
        status: 403,
        message: "Forbidden",
      },
      { status: 403 },
    );
  }

  if (!type) {
    return NextResponse.json({
      status: 400,
      message: "Bad Request! Type is required!",
    });
  }

  if (type === "resumable") {
    return handleCreateResumable(request, targetFolderId, context);
  }

  if (type === "chunk") {
    return handleUploadChunk(request, rawFolderId, context);
  }

  if (type === "folder") {
    return handleCreateFolder(request, targetFolderId);
  }

  if (type === "url") {
    return handleUrlUpload(request, targetFolderId, context);
  }

  if (type === "file") {
    return handleFileUpload(request, targetFolderId, context);
  }

  return NextResponse.json({
    status: 400,
    message: "Bad Request! Type is required!",
  });
}

/**
 * PUT /api/v2/drive/<id> — rename a file or folder.
 */
export async function PUT(
  request: NextRequest,
  { params }: ParamsType,
): Promise<NextResponse<FileResponse>> {
  const { id: idParam } = await params;
  const id = idParam?.[idParam.length - 1] as string;
  const { newName } = await request.json();

  const context = await getUserAccessContext();
  if (!context) {
    return NextResponse.json(
      {
        status: 401,
        message: "Unauthorized",
      },
      { status: 401 },
    );
  }

  if (!(await canAccessFolder(id, context))) {
    return NextResponse.json(
      {
        status: 403,
        message: "Forbidden",
      },
      { status: 403 },
    );
  }

  if (!newName) {
    return NextResponse.json(
      {
        status: 400,
        message: "Bad Request! New Name is required!",
      },
      { status: 400 },
    );
  }

  try {
    const file = await driveServices.renameFile(id, newName);

    return NextResponse.json({
      status: 200,
      message: "success rename file",
      id: file.id,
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
 * DELETE /api/v2/drive/<id> — delete a file or folder (with soft-delete
 * fallback handled in driveServices) and reconcile the owner's storage usage.
 */
export async function DELETE(
  request: NextRequest,
  { params }: ParamsType,
): Promise<NextResponse<FileResponse>> {
  const { id: idParam } = await params;
  const id = idParam?.[idParam.length - 1] as string;

  const context = await getUserAccessContext();
  if (!context) {
    return NextResponse.json(
      {
        status: 401,
        message: "Unauthorized",
      },
      { status: 401 },
    );
  }

  if (!(await canAccessFolder(id, context))) {
    return NextResponse.json(
      {
        status: 403,
        message: "Forbidden",
      },
      { status: 403 },
    );
  }

  try {
    const storageOwnerUsername = await getStorageOwnerUsername(id, context);
    const deleted = await driveServices.deleteFile(
      id,
      context.userSession.username,
    );
    const deletedSize = deleted?.size ? Number(deleted.size) : 0;
    if (storageOwnerUsername && deletedSize > 0) {
      await userServices.incrementStorageUsage(
        storageOwnerUsername,
        -deletedSize,
      );
    }

    return NextResponse.json({
      status: 200,
      message: "success delete folder",
    });
  } catch (error: any) {
    console.error("DELETE /api/v2/drive error:", error);
    return NextResponse.json(
      {
        status: 500,
        message: error?.message || "Failed to delete file",
        error: error?.message,
      },
      { status: 500 },
    );
  }
}
