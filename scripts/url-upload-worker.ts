// Load environment variables first
import { config } from "dotenv";
import { join } from "node:path";
config({ path: join(process.cwd(), ".env.local") });

import { Worker, type Job } from "bullmq";
import { Readable, Transform } from "node:stream";
import driveServices from "@/services/driveServices";
import userServices from "@/services/userServices";
import { getRedisConnectionOptions } from "@/lib/queue/redis";
import { getDriveClient } from "@/lib/gdrive";
import {
  URL_UPLOAD_QUEUE_NAME,
  type UrlUploadJobData,
  type UrlUploadProgress,
} from "@/lib/queue/url-upload";
import {
  createUploadProgress,
  updateUploadProgress,
  type UploadProgressUpdate,
} from "@/lib/supabase/db/upload-progress";
import { deleteCache } from "@/lib/node-cache";
import {
  isM3u8File,
  parseM3u8Content,
  downloadAndMergeSegments,
  estimateSegmentsSize,
  validateSegmentUrls,
} from "@/lib/m3u8/parser";

const PROGRESS_UPDATE_INTERVAL_MS = 10000;

const parseContentLength = (value: string | null) => {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

const getFilenameFromContentDisposition = (
  contentDisposition: string | null,
) => {
  if (!contentDisposition) return "";

  const filenameStarMatch = /filename\*=UTF-8''([^;]+)/i.exec(
    contentDisposition,
  );
  if (filenameStarMatch?.[1]) {
    try {
      return decodeURIComponent(filenameStarMatch[1]);
    } catch {
      return filenameStarMatch[1];
    }
  }

  const filenameMatch = /filename=\"?([^\";]+)\"?/i.exec(contentDisposition);
  return filenameMatch?.[1] ?? "";
};

const getFilenameFromUrl = (url: string) => {
  try {
    const urlObj = new URL(url);
    const name = urlObj.pathname.split("/").pop();
    return name ? decodeURIComponent(name) : "";
  } catch {
    return "";
  }
};

const updateJobProgress = async (job: Job, progress: UrlUploadProgress) => {
  // Update Supabase instead of Redis for progress tracking
  const update: UploadProgressUpdate = {
    state: progress.state,
    uploaded_bytes: progress.uploadedBytes,
    total_bytes: progress.totalBytes,
    file_name: progress.fileName,
    file_id: progress.fileId,
    error: progress.error,
  };

  try {
    await updateUploadProgress(job.id!, update);
  } catch (error) {
    console.warn("Failed to update URL upload progress", error);
  }
};

const createProgressStream = (onProgress: (uploadedBytes: number) => void) => {
  let uploaded = 0;
  let lastUpdateAt = 0;

  const progress = new Transform({
    transform(chunk, _encoding, callback) {
      uploaded += chunk.length;
      const now = Date.now();
      if (now - lastUpdateAt >= PROGRESS_UPDATE_INTERVAL_MS) {
        lastUpdateAt = now;
        onProgress(uploaded);
      }
      callback(null, chunk);
    },
  });

  return {
    progress,
    getBytes: () => uploaded,
    flush: () => onProgress(uploaded),
  };
};

const getStorageStatus = async (username: string) => {
  const billing = await userServices.resolveBillingStatus(username);
  const profile = billing.profile;
  return {
    usedBytes: profile.storage_used_bytes ?? 0,
    limitBytes: profile.storage_limit_bytes ?? 0,
    blocked: billing.blocked,
  };
};

/**
 * Upload a stream to Google Drive with progress tracking
 */
const uploadToGDrive = async (
  job: Job<UrlUploadJobData, UrlUploadProgress, string>,
  stream: Readable,
  fileName: string,
  mimeType: string,
  totalBytes: number | null,
  storageOwnerUsername: string,
  targetFolderId: string,
) => {
  await updateJobProgress(job, {
    state: "uploading",
    uploadedBytes: 0,
    totalBytes,
    fileName,
  });

  const storage = await getStorageStatus(storageOwnerUsername);
  if (storage.blocked) {
    throw new Error("Plan expired. Storage exceeds free limit.");
  }

  if (
    storage.limitBytes > 0 &&
    totalBytes !== null &&
    storage.usedBytes + totalBytes > storage.limitBytes
  ) {
    throw new Error("Storage limit exceeded");
  }

  const { progress, getBytes, flush } = createProgressStream(
    (uploadedBytes) => {
      void updateJobProgress(job, {
        state: "uploading",
        uploadedBytes,
        totalBytes,
        fileName,
      });
    },
  );

  const uploadStream = stream.pipe(progress);

  const uploaded = await driveServices.addFile(
    {
      name: fileName,
      mimeType,
      content: uploadStream,
    },
    targetFolderId,
  );

  flush();

  const sizeFromDrive = uploaded?.size ? Number(uploaded.size) : NaN;
  const uploadedSize = Number.isFinite(sizeFromDrive)
    ? sizeFromDrive
    : (totalBytes ?? getBytes());

  const finalStorage = await getStorageStatus(storageOwnerUsername);
  if (finalStorage.blocked) {
    if (uploaded?.id) {
      await driveServices.deleteFile(uploaded.id);
    }
    throw new Error("Plan expired. Storage exceeds free limit.");
  }

  if (
    finalStorage.limitBytes > 0 &&
    uploadedSize > 0 &&
    finalStorage.usedBytes + uploadedSize > finalStorage.limitBytes
  ) {
    if (uploaded?.id) {
      await driveServices.deleteFile(uploaded.id);
    }
    throw new Error("Storage limit exceeded");
  }

  if (uploadedSize > 0) {
    await userServices.incrementStorageUsage(
      storageOwnerUsername,
      uploadedSize,
    );
  }

  const total = totalBytes ?? uploadedSize;
  await updateJobProgress(job, {
    state: "completed",
    uploadedBytes: uploadedSize,
    totalBytes: total,
    fileName,
    fileId: uploaded?.id,
  });

  // Invalidate folder cache so UI reflects the new file immediately
  if (targetFolderId) {
    try {
      deleteCache(targetFolderId);
    } catch (e) {
      console.warn(
        `[${job.id}] Failed to invalidate cache for folder`,
        targetFolderId,
        e,
      );
    }
  }

  return {
    fileId: uploaded?.id,
    uploadedBytes: uploadedSize,
    totalBytes: total,
    fileName,
  };
};

const uploadFromUrl = async (
  job: Job<UrlUploadJobData, UrlUploadProgress, string>,
) => {
  const {
    url,
    fileName,
    targetFolderId,
    storageOwnerUsername,
    uploaderUsername,
  } = job.data;

  console.log(`[${job.id}] Starting upload from URL: ${url}`);

  const fetchWithTlsFallback = async (targetUrl: string) => {
    try {
      return await fetch(targetUrl);
    } catch (err: any) {
      const isTlsPacketError =
        err?.code === "ERR_SSL_PACKET_LENGTH_TOO_LONG" ||
        typeof err?.reason === "string"
          ? err.reason.includes("packet length too long")
          : false;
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
          `[${job.id}] TLS error (${err?.code ?? err?.reason}) for ${targetUrl}, retrying over HTTP -> ${httpUrl}`,
        );
        return await fetch(httpUrl);
      }
      throw err;
    }
  };

  // Create initial progress in Supabase
  try {
    await createUploadProgress(job.id!, "uploading", {
      uploaderUsername,
      storageOwnerUsername,
      targetFolderId,
    });
    console.log(`[${job.id}] Created initial progress record in Supabase`);
  } catch (error) {
    console.error(`[${job.id}] Failed to create progress in Supabase:`, error);
  }

  await updateJobProgress(job, {
    state: "uploading",
    uploadedBytes: 0,
    totalBytes: null,
    fileName: fileName ?? "",
  });

  try {
    // Check if URL is our own Drive download API
    const driveDownloadMatch = url.match(
      /\/api\/v2\/drive\/download\/([^/?]+)/,
    );

    if (driveDownloadMatch) {
      const fileId = driveDownloadMatch[1];
      console.log(
        `[${job.id}] Detected internal Drive download URL, using Drive API directly for file: ${fileId}`,
      );

      // Download directly from Drive using the Drive client
      const driveClient = await getDriveClient();

      // Get file metadata
      const metadata = await driveClient.files.get({
        fileId: fileId,
        fields: "id, name, mimeType, size",
      });

      const contentType = metadata.data.mimeType || "application/octet-stream";
      const resolvedName = fileName?.trim() || metadata.data.name || "download";
      const isM3u8 = isM3u8File(resolvedName, contentType);

      if (isM3u8) {
        console.log(
          `[${job.id}] M3U8 file detected in Drive, downloading content...`,
        );

        // Download the M3U8 content
        const mediaResponse = await driveClient.files.get(
          { fileId: fileId, alt: "media" },
          { responseType: "text" },
        );

        const m3u8Content =
          typeof mediaResponse.data === "string"
            ? mediaResponse.data
            : JSON.stringify(mediaResponse.data);

        console.log(
          `[${job.id}] M3U8 content preview:`,
          m3u8Content.substring(0, 500),
        );

        const parsed = parseM3u8Content(m3u8Content);
        console.log(
          `[${job.id}] M3U8 parsed - isValid: ${parsed.isValid}, segments: ${parsed.segments.length}`,
        );

        if (!parsed.isValid || parsed.segments.length === 0) {
          throw new Error(
            "M3U8 file in Drive has no valid segments or original URL context is lost. Please upload from the original M3U8 URL instead.",
          );
        }

        // Try to convert (segments need to have absolute URLs)
        const hasAbsoluteUrls = parsed.segments.some(
          (seg) =>
            seg.uri.startsWith("http://") || seg.uri.startsWith("https://"),
        );

        if (!hasAbsoluteUrls) {
          console.log(
            `[${job.id}] Segments have relative URLs, checking if they exist in Drive...`,
          );

          // Get the parent folder of the M3U8 file
          const fileMetadata = await driveClient.files.get({
            fileId: fileId,
            fields: "parents",
          });

          const parentFolderId = fileMetadata.data.parents?.[0];

          if (parentFolderId) {
            console.log(
              `[${job.id}] Checking folder ${parentFolderId} for segment files...`,
            );

            // List files in the same folder
            const folderFiles = await driveClient.files.list({
              q: `'${parentFolderId}' in parents and trashed=false`,
              fields: "files(id, name)",
            });

            const filesInFolder = folderFiles.data.files || [];
            console.log(
              `[${job.id}] Found ${filesInFolder.length} files in folder`,
            );

            // Map segment names to Drive file IDs
            const segmentMap = new Map<string, string>();
            for (const file of filesInFolder) {
              if (file.name && file.id) {
                segmentMap.set(file.name.toLowerCase(), file.id);
              }
            }

            // Check if all segments exist in Drive
            let allSegmentsFound = true;
            const driveSegmentUrls: string[] = [];

            for (const segment of parsed.segments) {
              const segmentName = segment.uri.split("/").pop()?.toLowerCase();
              if (segmentName && segmentMap.has(segmentName)) {
                const segmentFileId = segmentMap.get(segmentName)!;
                // Use Drive API direct download URL (doesn't require auth from worker)
                const driveUrl = `https://www.googleapis.com/drive/v3/files/${segmentFileId}?alt=media`;
                driveSegmentUrls.push(driveUrl);
                console.log(
                  `[${job.id}] Mapped ${segmentName} to Drive file ${segmentFileId}`,
                );
              } else {
                console.warn(
                  `[${job.id}] Segment not found in Drive: ${segment.uri}`,
                );
                allSegmentsFound = false;
                break;
              }
            }

            if (allSegmentsFound) {
              console.log(
                `[${job.id}] All ${parsed.segments.length} segments found in Drive, converting...`,
              );

              // Get an access token to build authenticated download URLs
              const tokenResp = await (
                driveClient as any
              )._options?.auth?.getAccessToken?.();
              const accessToken =
                typeof tokenResp === "string"
                  ? tokenResp
                  : (tokenResp?.token ?? tokenResp?.access_token);

              if (!accessToken) {
                throw new Error(
                  "Failed to obtain Drive access token for segment downloads.",
                );
              }

              // Create modified segments with Drive URLs
              const driveSegments = parsed.segments.map((seg, idx) => ({
                ...seg,
                uri: `${driveSegmentUrls[idx]}&access_token=${accessToken}`,
              }));

              // Update progress
              await updateJobProgress(job, {
                state: "uploading",
                uploadedBytes: 0,
                totalBytes: null,
                fileName: `${resolvedName.replace(/\.m3u8$/i, ".mp4")} (Converting...)`,
              });

              // Estimate size using duration heuristic since HEAD requests need auth
              const estimatedSize = parsed.duration * 500000; // Rough estimate: 500KB per second
              console.log(
                `[${job.id}] Estimated video size: ${Math.round(estimatedSize / 1024 / 1024)}MB`,
              );

              // Merge segments - use first segment URL as base (Drive signed URL)
              const videoStream = await downloadAndMergeSegments(
                driveSegments[0].uri,
                driveSegments,
              );

              const mp4Name = resolvedName.replace(/\.m3u8$/i, ".mp4");

              return await uploadToGDrive(
                job,
                videoStream,
                mp4Name,
                "video/mp4",
                estimatedSize || null,
                storageOwnerUsername,
                targetFolderId,
              );
            }
          }

          throw new Error(
            `M3U8 file has relative segment URLs but segments were not found in Drive. ` +
              `Please ensure all .ts segment files are in the same folder, or upload from the original M3U8 URL.`,
          );
        }

        console.log(
          `[${job.id}] M3U8 contains ${parsed.segments.length} segments with absolute URLs, converting...`,
        );

        // Update progress
        await updateJobProgress(job, {
          state: "uploading",
          uploadedBytes: 0,
          totalBytes: null,
          fileName: `${resolvedName.replace(/\.m3u8$/i, ".mp4")} (Converting...)`,
        });

        // Validate and merge segments
        const validation = await validateSegmentUrls(url, parsed.segments);
        console.log(
          `[${job.id}] Segment validation: ${validation.valid} valid, ${validation.invalid} invalid`,
        );

        const estimatedSize = await estimateSegmentsSize(url, parsed.segments);
        console.log(
          `[${job.id}] Estimated video size: ${Math.round(estimatedSize / 1024 / 1024)}MB`,
        );

        const videoStream = await downloadAndMergeSegments(
          url,
          parsed.segments,
        );
        const mp4Name = resolvedName.replace(/\.m3u8$/i, ".mp4");

        return await uploadToGDrive(
          job,
          videoStream,
          mp4Name,
          "video/mp4",
          estimatedSize || null,
          storageOwnerUsername,
          targetFolderId,
        );
      } else {
        // Not M3U8, just copy the file
        console.log(
          `[${job.id}] Non-M3U8 file in Drive, downloading and re-uploading...`,
        );

        const mediaResponse = await driveClient.files.get(
          { fileId: fileId, alt: "media" },
          { responseType: "stream" },
        );

        const fileSize = metadata.data.size
          ? parseInt(metadata.data.size)
          : null;

        return await uploadToGDrive(
          job,
          mediaResponse.data as any,
          resolvedName,
          contentType,
          fileSize,
          storageOwnerUsername,
          targetFolderId,
        );
      }
    }

    // Regular external URL handling
    const response = await fetchWithTlsFallback(url);

    if (!response.ok) {
      throw new Error(
        response.statusText || "Failed to download file from URL.",
      );
    }

    if (!response.body) {
      throw new Error("Failed to read file body");
    }

    const contentType =
      response.headers.get("content-type") || "application/octet-stream";
    const headerName = getFilenameFromContentDisposition(
      response.headers.get("content-disposition"),
    );
    const urlName = getFilenameFromUrl(url);
    let resolvedName = fileName?.trim() || headerName || urlName || "download";

    // Check if it's an M3U8 file
    const isM3u8 = isM3u8File(resolvedName, contentType);

    if (isM3u8) {
      console.log(`[${job.id}] Detected M3U8 playlist, processing...`);

      // Read M3U8 content - make sure we're reading as text
      let m3u8Content: string;
      try {
        m3u8Content = await response.text();
      } catch (readError) {
        console.error(
          `[${job.id}] Failed to read M3U8 content:`,
          readError instanceof Error ? readError.message : "Unknown error",
        );
        throw new Error(
          `Failed to read M3U8 file: ${readError instanceof Error ? readError.message : "Unknown error"}`,
        );
      }

      if (!m3u8Content || m3u8Content.trim().length === 0) {
        throw new Error("M3U8 file is empty");
      }

      console.log(
        `[${job.id}] M3U8 content preview:`,
        m3u8Content.substring(0, 500),
      );

      const parsed = parseM3u8Content(m3u8Content);

      console.log(
        `[${job.id}] M3U8 parsed - isValid: ${parsed.isValid}, segments: ${parsed.segments.length}`,
      );

      // Check if segments have absolute URLs or need base URL resolution
      const hasAbsoluteUrls =
        parsed.segments.length > 0 &&
        parsed.segments.some(
          (seg) =>
            seg.uri.startsWith("http://") || seg.uri.startsWith("https://"),
        );

      console.log(
        `[${job.id}] M3U8 segments have absolute URLs: ${hasAbsoluteUrls}`,
      );

      if (!parsed.isValid || parsed.segments.length === 0) {
        console.warn(
          `[${job.id}] M3U8 parsing failed or no segments found, uploading as-is`,
        );
        console.warn(`[${job.id}] Full M3U8 content:`, m3u8Content);
        // Fallback: upload m3u8 file as-is
        const bodyStream = Readable.from([m3u8Content]);
        return await uploadToGDrive(
          job,
          bodyStream,
          resolvedName,
          contentType,
          m3u8Content.length,
          storageOwnerUsername,
          targetFolderId,
        );
      } else {
        // Convert m3u8 to video
        console.log(
          `[${job.id}] M3U8 contains ${parsed.segments.length} segments, merging...`,
        );

        // Update progress to show conversion status
        await updateJobProgress(job, {
          state: "uploading",
          uploadedBytes: 0,
          totalBytes: null,
          fileName: `${resolvedName.replace(/\.m3u8$/i, ".mp4")} (Converting...)`,
        });

        try {
          // Validate segment URLs first
          console.log(`[${job.id}] Validating M3U8 segment URLs...`);
          const validation = await validateSegmentUrls(url, parsed.segments);
          console.log(
            `[${job.id}] Segment validation: ${validation.valid} valid, ${validation.invalid} invalid`,
          );
          if (validation.invalid > 0) {
            console.warn(
              `[${job.id}] Some segments are inaccessible:`,
              validation.errors,
            );
          }

          // Estimate total size
          const estimatedSize = await estimateSegmentsSize(
            url,
            parsed.segments,
          );
          console.log(
            `[${job.id}] Estimated M3U8 video size: ${Math.round(estimatedSize / 1024 / 1024)}MB`,
          );

          console.log(
            `[${job.id}] M3U8 segments: ${parsed.segments.map((s) => s.uri).join(", ")}`,
          );

          // Merge segments into video stream
          const videoStream = await downloadAndMergeSegments(
            url,
            parsed.segments,
          );

          // Update filename to .mp4
          resolvedName = resolvedName.replace(/\.m3u8$/i, ".mp4");

          return await uploadToGDrive(
            job,
            videoStream,
            resolvedName,
            "video/mp4",
            estimatedSize || null,
            storageOwnerUsername,
            targetFolderId,
          );
        } catch (mergeError) {
          console.error(`[${job.id}] M3U8 merge failed:`, mergeError);
          throw new Error(
            `Failed to convert M3U8 to video: ${
              mergeError instanceof Error ? mergeError.message : "Unknown error"
            }`,
          );
        }
      }
    } else {
      // Regular file upload (not M3U8)
      const totalBytes = parseContentLength(
        response.headers.get("content-length"),
      );

      const bodyStream = Readable.fromWeb(response.body as any);
      return await uploadToGDrive(
        job,
        bodyStream,
        resolvedName,
        contentType,
        totalBytes,
        storageOwnerUsername,
        targetFolderId,
      );
    }
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Failed to upload file from URL.";
    console.error(`[${job.id}] Upload error: ${message}`);
    await updateJobProgress(job, { state: "error", error: message });
    throw error;
  }
};

const worker = new Worker<UrlUploadJobData, UrlUploadProgress, string>(
  URL_UPLOAD_QUEUE_NAME,
  uploadFromUrl,
  {
    connection: getRedisConnectionOptions(),
    concurrency: 1,
    // Throttle Redis requests to avoid hitting provider rate limits
    limiter: {
      max: 5,
      duration: 1000,
    },
  },
);

console.log(`✅ URL Upload Worker started`);
console.log(`📦 Queue: ${URL_UPLOAD_QUEUE_NAME}`);
console.log(`🔄 Concurrency: 1`);
console.log(`⏳ Waiting for jobs...`);

worker.on("completed", (job) => {
  console.log(`✅ URL upload completed: ${job.id}`);
});

worker.on("failed", (job, error) => {
  console.error(`❌ URL upload failed: ${job?.id}`, error);
});

worker.on("error", (error) => {
  console.error("❌ Worker error:", error);
});

const shutdown = async () => {
  console.log("\n🛑 Shutting down worker...");
  await worker.close();
  console.log("✅ Worker shut down gracefully");
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
