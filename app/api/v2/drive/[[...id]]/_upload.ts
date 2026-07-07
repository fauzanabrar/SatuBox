import { NextRequest, NextResponse } from "next/server";
import { FileResponse } from "@/types/api/file";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";
import Busboy from "busboy";
import { deleteCache } from "@/lib/node-cache";
import driveServices from "@/services/driveServices";
import userServices from "@/services/userServices";
import {
  getUrlUploadQueue,
  type UrlUploadJobData,
} from "@/lib/queue/url-upload";
import { createUploadProgress } from "@/lib/supabase/db/upload-progress";
import {
  createByteCounter,
  getStorageStatus,
  parseContentLength,
  getFilenameFromContentDisposition,
  getFilenameFromUrl,
  type UploadResult,
  type UserAccessContext,
} from "./_shared";

const streamUploadFiles = async (
  request: NextRequest,
  targetFolderId: string,
  uploadedIds: string[],
) => {
  const contentType = request.headers.get("content-type") ?? "";

  if (!contentType.includes("multipart/form-data")) {
    throw new Error("Invalid content type");
  }

  if (!request.body) {
    throw new Error("Missing request body");
  }

  const uploads: Promise<UploadResult>[] = [];
  let fileCount = 0;

  const busboy = Busboy({
    headers: {
      "content-type": contentType,
    },
  });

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
        .then((uploaded) => {
          const sizeFromDrive = uploaded?.size ? Number(uploaded.size) : NaN;
          const size = Number.isFinite(sizeFromDrive)
            ? sizeFromDrive
            : getBytes();

          if (uploaded?.id) {
            uploadedIds.push(uploaded.id);
          }

          return {
            id: uploaded?.id,
            size,
          };
        });

      uploads.push(uploadPromise);
    },
  );

  const bodyStream = Readable.fromWeb(request.body as any);
  const finished = new Promise<void>((resolve, reject) => {
    busboy.once("close", resolve);
    busboy.once("finish", resolve);
    busboy.once("error", reject);
    bodyStream.once("error", reject);
  });

  bodyStream.pipe(busboy);
  await finished;

  return {
    fileCount,
    uploadedIds,
    results: uploads.length > 0 ? await Promise.all(uploads) : [],
  };
};

/** POST /api/v2/drive/file/<folderId> — direct multipart upload. */
export async function handleFileUpload(
  request: NextRequest,
  targetFolderId: string,
  context: UserAccessContext,
): Promise<NextResponse<FileResponse>> {
  const uploadedIds: string[] = [];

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

    const { fileCount, results } = await streamUploadFiles(
      request,
      targetFolderId,
      uploadedIds,
    );

    if (fileCount < 1) {
      return NextResponse.json({
        status: 400,
        message: "Your files not found",
      });
    }

    const totalBytes = results.reduce((sum, result) => {
      const size = Number.isFinite(result.size) ? result.size : 0;
      return sum + size;
    }, 0);

    if (
      storage.limitBytes > 0 &&
      totalBytes > 0 &&
      storage.usedBytes + totalBytes > storage.limitBytes
    ) {
      if (uploadedIds.length > 0) {
        await Promise.all(
          uploadedIds.map((id) => driveServices.deleteFile(id)),
        );
      }
      return NextResponse.json(
        {
          status: 413,
          message: "Storage limit exceeded",
        },
        { status: 413 },
      );
    }

    if (totalBytes > 0) {
      await userServices.incrementStorageUsage(
        storage.ownerUsername,
        totalBytes,
      );
    }

    // Clear folder cache so uploaded files appear immediately
    if (targetFolderId) {
      deleteCache(targetFolderId);
    }

    return NextResponse.json({
      status: 200,
      message: "success upload all files",
    });
  } catch (error: any) {
    if (uploadedIds.length > 0) {
      await Promise.all(uploadedIds.map((id) => driveServices.deleteFile(id)));
    }

    if (error?.message === "Invalid content type") {
      return NextResponse.json(
        {
          status: 400,
          message: "Invalid content type",
        },
        { status: 400 },
      );
    }

    if (error?.message === "Missing request body") {
      return NextResponse.json(
        {
          status: 400,
          message: "Missing request body",
        },
        { status: 400 },
      );
    }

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

/** POST /api/v2/drive/url/<folderId> — upload from URL (async queue or sync). */
export async function handleUrlUpload(
  request: NextRequest,
  targetFolderId: string,
  context: UserAccessContext,
): Promise<NextResponse<FileResponse>> {
  const { url, fileName } = await request.json();
  const useProgress = request.nextUrl.searchParams.get("progress") === "1";

  if (!url) {
    return NextResponse.json({
      status: 400,
      message: "Bad Request! Url is required!",
    });
  }

  let urlObj: URL;
  try {
    urlObj = new URL(url);
  } catch {
    return NextResponse.json({
      status: 400,
      message: "Bad Request! Url is invalid!",
    });
  }

  if (!["http:", "https:"].includes(urlObj.protocol)) {
    return NextResponse.json({
      status: 400,
      message: "Bad Request! Url protocol is invalid!",
    });
  }

  if (useProgress) {
    try {
      const trimmedName =
        typeof fileName === "string" ? fileName.trim() : undefined;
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

      const queue = getUrlUploadQueue();
      const uploadId = randomUUID();
      const jobData: UrlUploadJobData = {
        url: urlObj.toString(),
        fileName: trimmedName,
        targetFolderId,
        uploaderUsername: context.userSession.username,
        storageOwnerUsername: storage.ownerUsername,
      };

      const job = await queue.add("url-upload", jobData, {
        jobId: uploadId,
      });

      // Create initial progress record in Supabase
      await createUploadProgress(uploadId, "queued", {
        uploaderUsername: context.userSession.username,
        storageOwnerUsername: storage.ownerUsername,
        targetFolderId,
      });

      return NextResponse.json({
        status: 200,
        message: "url upload started",
        uploadId,
      });
    } catch (error: any) {
      return NextResponse.json(
        {
          status: 500,
          message: "error",
          error: error?.message ?? "Failed to start upload",
        },
        { status: 500 },
      );
    }
  }

  try {
    const fetchWithTlsFallback = async (targetUrl: string) => {
      try {
        return await fetch(targetUrl);
      } catch (err: any) {
        const isTlsPacketError =
          err?.code === "ERR_SSL_PACKET_LENGTH_TOO_LONG" ||
          (typeof err?.reason === "string" &&
            err.reason.includes("packet length too long"));
        const isWrongVersion =
          err?.code === "ERR_SSL_WRONG_VERSION_NUMBER" ||
          (typeof err?.reason === "string" &&
            err.reason.includes("wrong version number"));

        if (
          (isTlsPacketError || isWrongVersion) &&
          targetUrl.startsWith("https://")
        ) {
          const httpUrl = targetUrl.replace(/^https:\/\//i, "http://");
          console.warn(
            `TLS error (${err?.code ?? err?.reason}) for ${targetUrl}, retrying over HTTP -> ${httpUrl}`,
          );
          return await fetch(httpUrl);
        }
        throw err;
      }
    };

    const response = await fetchWithTlsFallback(urlObj.toString());

    if (!response.ok) {
      return NextResponse.json({
        status: 400,
        message: "Failed to download file",
        error: response.statusText,
      });
    }

    if (!response.body) {
      return NextResponse.json({
        status: 400,
        message: "Failed to read file body",
      });
    }

    const contentType =
      response.headers.get("content-type") || "application/octet-stream";
    const headerName = getFilenameFromContentDisposition(
      response.headers.get("content-disposition"),
    );
    const urlName = getFilenameFromUrl(urlObj.toString());
    const name = fileName || headerName || urlName || "download";

    const newFile = {
      name,
      mimeType: contentType,
      content: Readable.fromWeb(response.body as any),
    };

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

    const contentSize = parseContentLength(
      response.headers.get("content-length"),
    );
    if (
      storage.limitBytes > 0 &&
      contentSize !== null &&
      !Number.isNaN(contentSize) &&
      storage.usedBytes + contentSize > storage.limitBytes
    ) {
      return NextResponse.json(
        {
          status: 413,
          message: "Storage limit exceeded",
        },
        { status: 413 },
      );
    }

    const uploaded = await driveServices.addFile(newFile, targetFolderId);

    let uploadedSize =
      contentSize !== null && !Number.isNaN(contentSize)
        ? contentSize
        : uploaded?.size
          ? Number(uploaded.size)
          : 0;

    if (Number.isNaN(uploadedSize)) {
      uploadedSize = 0;
    }

    if (uploadedSize > 0) {
      const totalBytes = storage.usedBytes + uploadedSize;
      if (storage.limitBytes > 0 && totalBytes > storage.limitBytes) {
        if (uploaded?.id) {
          await driveServices.deleteFile(uploaded.id);
        }
        return NextResponse.json(
          {
            status: 413,
            message: "Storage limit exceeded",
          },
          { status: 413 },
        );
      }
      await userServices.incrementStorageUsage(
        storage.ownerUsername,
        uploadedSize,
      );
    }

    // Clear folder cache so uploaded file appears immediately
    if (targetFolderId) {
      deleteCache(targetFolderId);
    }

    return NextResponse.json({
      status: 200,
      message: "success upload file from url",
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
