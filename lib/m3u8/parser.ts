import { Readable } from "node:stream";
import { createWriteStream, existsSync } from "node:fs";
import { writeFile, mkdir, rm, readFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { randomUUID } from "node:crypto";

// M3U8 parsing using regex since we can't rely on npm m3u8-parser
export interface ParsedM3u8 {
  isValid: boolean;
  segments: M3u8Segment[];
  targetDuration: number;
  duration: number;
  isLivePlaylist: boolean;
}

export interface M3u8Segment {
  uri: string;
  duration: number;
  title?: string;
}

/**
 * Check if a filename or content type indicates m3u8 file
 */
export function isM3u8File(fileName: string, contentType?: string): boolean {
  const lowerName = fileName.toLowerCase();
  const isM3u8Extension = lowerName.endsWith(".m3u8");
  const isM3u8MimeType =
    (contentType?.includes("mpegurl") ?? false) ||
    (contentType?.includes("m3u") ?? false);

  return isM3u8Extension || isM3u8MimeType;
}

/**
 * Parse M3U8 playlist content using regex
 */
export function parseM3u8Content(content: string): ParsedM3u8 {
  try {
    const lines = content.split("\n");
    const segments: M3u8Segment[] = [];
    let targetDuration = 10;
    let isLivePlaylist = true;
    let duration = 0;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();

      // Parse target duration
      if (line.startsWith("#EXT-X-TARGETDURATION:")) {
        const match = line.match(/#EXT-X-TARGETDURATION:(\d+)/);
        if (match) {
          targetDuration = parseInt(match[1], 10);
        }
      }

      // Check if it's a VOD (not live)
      if (line === "#EXT-X-ENDLIST") {
        isLivePlaylist = false;
      }

      // Parse EXTINF lines (segment info)
      if (line.startsWith("#EXTINF:")) {
        const match = line.match(/#EXTINF:([\d.]+)(?:,(.*))?/);
        if (match && i + 1 < lines.length) {
          const segmentDuration = parseFloat(match[1]);
          const segmentTitle = match[2] || undefined;
          const segmentUri = lines[i + 1].trim();

          if (segmentUri && !segmentUri.startsWith("#")) {
            segments.push({
              uri: segmentUri,
              duration: segmentDuration,
              title: segmentTitle,
            });
            duration += segmentDuration;
            i++; // Skip the next line since we processed it
          }
        }
      }
    }

    if (segments.length === 0) {
      return {
        isValid: false,
        segments: [],
        targetDuration: 0,
        duration: 0,
        isLivePlaylist: false,
      };
    }

    return {
      isValid: true,
      segments,
      targetDuration,
      duration,
      isLivePlaylist,
    };
  } catch (error) {
    console.error("[M3U8] Failed to parse M3U8:", error);
    return {
      isValid: false,
      segments: [],
      targetDuration: 0,
      duration: 0,
      isLivePlaylist: false,
    };
  }
}

/**
 * Resolve absolute URL for a segment
 */
export function resolveSegmentUrl(
  baseUrl: string,
  segmentPath: string,
): string {
  if (segmentPath.startsWith("http://") || segmentPath.startsWith("https://")) {
    return segmentPath;
  }

  try {
    const baseUrlObj = new URL(baseUrl);
    const basePath = baseUrlObj.pathname.substring(
      0,
      baseUrlObj.pathname.lastIndexOf("/") + 1,
    );
    const resolvedPath = new URL(segmentPath, baseUrlObj.origin + basePath)
      .href;
    return resolvedPath;
  } catch {
    return segmentPath;
  }
}

/**
 * Download and merge M3U8 segments using ffmpeg
 */
export async function downloadAndMergeSegments(
  playlistUrl: string,
  segments: M3u8Segment[],
  onProgress?: (downloadedSegments: number, totalSegments: number) => void,
): Promise<Readable> {
  let ffmpeg: any;
  let ffmpegPath: string | undefined;

  try {
    ffmpeg = require("fluent-ffmpeg");
    // Helper to safely set ffmpeg path only if it exists
    const trySetPath = (path: string | undefined, label: string) => {
      if (!path) return false;
      if (!existsSync(path)) {
        console.warn(`[M3U8] ${label} not found at ${path}`);
        return false;
      }
      ffmpeg.setFfmpegPath(path);
      ffmpegPath = path;
      console.log(`[M3U8] Using ${label} at: ${path}`);
      return true;
    };

    // 1) Respect explicit env override
    if (!trySetPath(process.env.FFMPEG_PATH, "FFMPEG_PATH")) {
      // 2) Try bundled ffmpeg-static
      try {
        const bundled = require("ffmpeg-static");
        trySetPath(bundled, "bundled FFmpeg (ffmpeg-static)");
      } catch {}

      // 3) Try @ffmpeg-installer/ffmpeg
      if (!ffmpegPath) {
        try {
          const ffmpegInstaller = require("@ffmpeg-installer/ffmpeg");
          trySetPath(ffmpegInstaller.path, "FFmpeg installer");
        } catch {}
      }
    }

    // 4) Final fallback: rely on system PATH
    if (!ffmpegPath) {
      console.warn(
        "[M3U8] No bundled FFmpeg found. Falling back to system 'ffmpeg' in PATH. " +
          "If this fails, install ffmpeg (apt install ffmpeg) or install ffmpeg-static and rerun pnpm install.",
      );
    }
  } catch {
    throw new Error(
      "fluent-ffmpeg not installed. Please install fluent-ffmpeg.",
    );
  }

  const tempDir = join(tmpdir(), `m3u8-${randomUUID()}`);
  await mkdir(tempDir, { recursive: true });

  try {
    // Create concat demuxer file listing all segments
    const segmentUrls = segments.map((seg) =>
      resolveSegmentUrl(playlistUrl, seg.uri),
    );

    if (segmentUrls.length === 0) {
      throw new Error("No valid segments found in M3U8 playlist");
    }

    // Write concat file for ffmpeg
    const concatFile = join(tempDir, "concat.txt");
    // FFmpeg concat demuxer format requires proper escaping
    const concatContent = segmentUrls
      .map((url) => {
        // Escape quotes and backslashes for FFmpeg concat format
        const escapedUrl = url.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
        return `file '${escapedUrl}'`;
      })
      .join("\n");
    await writeFile(concatFile, concatContent);

    console.log(
      `[M3U8] Created concat file with ${segmentUrls.length} segments`,
    );

    // Use ffmpeg to merge segments
    const outputFile = join(tempDir, "merged.mp4");

    return new Promise((resolve, reject) => {
      const ffmpegCmd = ffmpeg()
        .input(concatFile)
        .inputOptions("-protocol_whitelist", "file,http,https,tcp,tls")
        .inputOptions("-f", "concat")
        .inputOptions("-safe", "0")
        .output(outputFile)
        .outputOptions("-c", "copy") // Copy codec without re-encoding for speed
        .outputOptions("-bsf:a", "aac_adtstoasc") // For MP4 audio
        .on("start", (cmd: string) => {
          console.log(`[M3U8] FFmpeg command started`);
        })
        .on("progress", (progress: any) => {
          console.log(
            `[M3U8] FFmpeg progress: ${Math.round(progress.percent || 0)}%`,
          );
        })
        .on("end", async () => {
          try {
            console.log("[M3U8] FFmpeg merge completed, creating stream");
            const fileBuffer = await readFile(outputFile);

            // Create a readable stream from the buffer
            const stream = Readable.from([fileBuffer]);

            // Return stream and cleanup in background
            resolve(stream);

            // Cleanup after a delay to ensure stream is being read
            setTimeout(async () => {
              try {
                await rm(tempDir, { recursive: true, force: true });
                console.log("[M3U8] Cleaned up temp directory");
              } catch (error) {
                console.warn("[M3U8] Failed to cleanup temp directory:", error);
              }
            }, 1000);
          } catch (error) {
            reject(error);
          }
        })
        .on("error", (err: any) => {
          console.error("[M3U8] FFmpeg error:", err);
          console.error("[M3U8] Error details:", {
            message: err.message,
            code: err.code,
          });
          reject(
            new Error(
              `FFmpeg merge failed: ${err.message || "Unknown error"}. This may be due to invalid segment URLs or inaccessible segments.`,
            ),
          );
        });

      ffmpegCmd.run();
    });
  } catch (error) {
    // Cleanup on error
    try {
      await rm(tempDir, { recursive: true, force: true });
    } catch (cleanupError) {
      console.warn("[M3U8] Failed to cleanup temp directory on error");
    }
    throw error;
  }
}

/**
 * Validate that segment URLs are accessible
 */
export async function validateSegmentUrls(
  playlistUrl: string,
  segments: M3u8Segment[],
): Promise<{ valid: number; invalid: number; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  let validCount = 0;
  let invalidCount = 0;

  // Test first 3 segments to avoid timeout
  for (const segment of segments.slice(0, 3)) {
    const segmentUrl = resolveSegmentUrl(playlistUrl, segment.uri);
    try {
      const response = await fetch(segmentUrl, { method: "HEAD" });
      if (response.ok) {
        validCount++;
      } else {
        invalidCount++;
        errors[segmentUrl] = `HTTP ${response.status}`;
      }
    } catch (error) {
      invalidCount++;
      errors[segmentUrl] =
        error instanceof Error ? error.message : "Unknown error";
    }
  }

  return { valid: validCount, invalid: invalidCount, errors };
}

/**
 * Get total file size for all segments
 */
export async function estimateSegmentsSize(
  playlistUrl: string,
  segments: M3u8Segment[],
): Promise<number> {
  let totalSize = 0;

  for (const segment of segments.slice(0, 3)) {
    // Sample first 3 segments for size estimation
    const segmentUrl = resolveSegmentUrl(playlistUrl, segment.uri);
    try {
      const response = await fetch(segmentUrl, { method: "HEAD" });
      const contentLength = response.headers.get("content-length");
      if (contentLength) {
        totalSize += Number(contentLength);
      }
    } catch (error) {
      console.warn(`[M3U8] Failed to get size for segment: ${segmentUrl}`);
    }
  }

  // Estimate total based on sample
  if (segments.length > 0 && totalSize > 0) {
    totalSize = Math.round(
      (totalSize / Math.min(3, segments.length)) * segments.length,
    );
  }

  return totalSize;
}
