import type { Readable } from "node:stream";
import { getDriveClient } from "@/lib/gdrive";
import type {
  StorageDriver,
  StoragePutInput,
  StoragePutResult,
  StorageGetResult,
} from "./driver";

/**
 * Google Drive storage driver. Stores each object as a Drive file inside the
 * tenant's container (Drive folder) and returns the Drive file id as the
 * opaque backendId. Listing/keys/quota are handled one layer up, so this
 * driver never lists folders or resolves names — the object index does.
 */

const basename = (key: string) => {
  const parts = key.split("/").filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1] : key;
};

export const driveDriver: StorageDriver = {
  backend: "gdrive",

  async put({
    container,
    key,
    content,
    contentType,
  }: StoragePutInput): Promise<StoragePutResult> {
    const driveClient = await getDriveClient();

    const response = await driveClient.files.create({
      requestBody: {
        name: basename(key),
        parents: [container],
      },
      media: {
        mimeType: contentType || "application/octet-stream",
        body: content,
      },
      fields: "id, size, md5Checksum, mimeType",
      uploadType: "resumable",
    });

    const data = response.data as {
      id?: string;
      size?: string;
      md5Checksum?: string;
      mimeType?: string;
    };

    if (!data.id) {
      throw new Error("Drive upload returned no file id");
    }

    return {
      backendId: data.id,
      size: data.size ? Number(data.size) : 0,
      etag: data.md5Checksum,
      contentType: data.mimeType,
    };
  },

  async get(backendId: string): Promise<StorageGetResult> {
    const driveClient = await getDriveClient();

    // Single call: stream the bytes and read content-type/length from the media
    // response headers. The object index already holds size/etag as a fallback,
    // so a separate metadata round-trip is unnecessary.
    const media = await driveClient.files.get(
      { fileId: backendId, alt: "media" },
      { responseType: "stream" },
    );

    // media.headers is a Fetch `Headers` object in newer gaxios, but be
    // defensive in case a version returns a plain object.
    const rawHeaders = media.headers as any;
    const readHeader = (name: string): string | undefined => {
      if (!rawHeaders) return undefined;
      if (typeof rawHeaders.get === "function") {
        return rawHeaders.get(name) ?? undefined;
      }
      return rawHeaders[name];
    };

    const contentLength = readHeader("content-length");

    return {
      stream: media.data as unknown as Readable,
      contentType: readHeader("content-type") || "application/octet-stream",
      size: contentLength ? Number(contentLength) : null,
      etag: undefined,
    };
  },

  async copy(
    sourceBackendId: string,
    { container, key, contentType }: Omit<StoragePutInput, "content">,
  ): Promise<StoragePutResult> {
    const driveClient = await getDriveClient();

    const response = await driveClient.files.copy({
      fileId: sourceBackendId,
      requestBody: {
        name: basename(key),
        parents: [container],
      },
      fields: "id, size, md5Checksum, mimeType",
    });

    const data = response.data as {
      id?: string;
      size?: string;
      md5Checksum?: string;
      mimeType?: string;
    };

    if (!data.id) {
      throw new Error("Drive copy returned no file id");
    }

    return {
      backendId: data.id,
      size: data.size ? Number(data.size) : 0,
      etag: data.md5Checksum,
      contentType: data.mimeType || contentType,
    };
  },

  async delete(backendId: string): Promise<void> {
    const driveClient = await getDriveClient();
    try {
      await driveClient.files.delete({ fileId: backendId });
    } catch (error: any) {
      // Fall back to trashing if a hard delete isn't permitted for this file.
      console.warn(
        `Drive hard-delete failed for ${backendId}, trashing instead:`,
        error?.message,
      );
      await driveClient.files.update({
        fileId: backendId,
        requestBody: { trashed: true },
      });
    }
  },
};
