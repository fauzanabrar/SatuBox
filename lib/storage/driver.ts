import type { Readable } from "node:stream";

/**
 * Backend-agnostic blob storage interface.
 *
 * A driver stores/fetches/deletes opaque blobs by a driver-specific
 * `backendId`. It knows NOTHING about tenants, keys, quotas, or listing —
 * that logical layer lives in the object index (`lib/supabase/db/objects.ts`)
 * and `services/objectService.ts`. This split is what lets us swap Google
 * Drive for an S3-compatible backend (R2 / Supabase Storage / MinIO) later
 * without touching the API or the object index.
 */

export type StoragePutInput = {
  /** Driver container: a Google Drive folder id today; an S3 bucket later. */
  container: string;
  /** Logical object key — drives the physical/display name. */
  key: string;
  content: Readable;
  contentType?: string;
};

export type StoragePutResult = {
  /** Opaque handle used to fetch/delete the blob later (Drive file id, S3 key…). */
  backendId: string;
  /** Bytes stored, or 0 if the backend did not report a size. */
  size: number;
  /** Content hash if the backend provides one (Drive md5Checksum). */
  etag?: string;
  contentType?: string;
};

export type StorageGetResult = {
  stream: Readable;
  contentType: string;
  size: number | null;
  etag?: string;
};

export interface StorageDriver {
  /** Stable id persisted on each object row so reads route to the right driver. */
  readonly backend: string;
  put(input: StoragePutInput): Promise<StoragePutResult>;
  get(backendId: string): Promise<StorageGetResult>;
  delete(backendId: string): Promise<void>;
  /**
   * Optional server-side copy (avoids streaming bytes through the app). When a
   * driver can't copy natively, objectService falls back to get() + put().
   */
  copy?(
    sourceBackendId: string,
    input: Omit<StoragePutInput, "content">,
  ): Promise<StoragePutResult>;
}
