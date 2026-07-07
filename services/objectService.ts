import type { Readable } from "node:stream";
import userServices from "@/services/userServices";
import { getStorageDriver, type StoragePutResult } from "@/lib/storage";
import {
  getObjectRecord,
  upsertObjectRecord,
  deleteObjectRecord,
  listObjectRecords,
  type ObjectRecord,
} from "@/lib/supabase/db/objects";

/**
 * Object-storage domain layer. Composes a storage driver (bytes) with the
 * object index (keys/metadata) and reuses the existing billing/quota logic in
 * userServices. The HTTP layer (app/api/v2/objects) stays thin and backend-
 * agnostic — swap the driver in lib/storage and everything here still works.
 */

const DEFAULT_BUCKET = "default";

export const STORAGE_LIMIT_EXCEEDED = "STORAGE_LIMIT_EXCEEDED";
export const PLAN_EXPIRED = "PLAN_EXPIRED";

export type PutObjectParams = {
  username: string;
  key: string;
  content: Readable;
  contentType?: string;
  bucket?: string;
};

async function putObject(params: PutObjectParams): Promise<ObjectRecord> {
  const { username, key, content } = params;
  const bucket = params.bucket || DEFAULT_BUCKET;

  const billing = await userServices.resolveBillingStatus(username);
  if (billing.blocked) {
    throw new Error(PLAN_EXPIRED);
  }
  const limitBytes = billing.profile.storage_limit_bytes ?? 0;
  const usedBytes = billing.profile.storage_used_bytes ?? 0;

  // Reuse the root folder id resolved by resolveBillingStatus above; only fall
  // back to ensureRootFolder (a DB write + Drive call) if it isn't set yet.
  const rootFolderId =
    billing.profile.root_folder_id ||
    (await userServices.ensureRootFolder(username));
  const driver = getStorageDriver();

  const existing = await getObjectRecord(username, bucket, key);

  const put = await driver.put({
    container: rootFolderId,
    key,
    content,
    contentType: params.contentType,
  });

  const oldSize = existing?.size_bytes ?? 0;
  const delta = put.size - oldSize;

  // Stream size is unknown up front, so enforce quota post-upload and roll
  // back the freshly stored blob on overflow (mirrors the drive route).
  if (limitBytes > 0 && delta > 0 && usedBytes + delta > limitBytes) {
    try {
      await driver.delete(put.backendId);
    } catch (e) {
      console.warn("Failed to roll back oversized object", e);
    }
    throw new Error(STORAGE_LIMIT_EXCEEDED);
  }

  // Overwrite semantics: remove the previous blob now the new one is stored.
  if (existing && existing.backend_id !== put.backendId) {
    try {
      const existingDriver = getStorageDriver(existing.backend);
      await existingDriver.delete(existing.backend_id);
    } catch (e) {
      console.warn("Failed to delete replaced object blob", e);
    }
  }

  const record = await upsertObjectRecord({
    ownerUsername: username,
    bucket,
    objectKey: key,
    backend: driver.backend,
    backendId: put.backendId,
    sizeBytes: put.size,
    contentType: put.contentType ?? params.contentType ?? null,
    etag: put.etag ?? null,
  });

  if (delta !== 0) {
    await userServices.incrementStorageUsage(username, delta);
  }

  return record;
}

export type GetObjectResult = {
  record: ObjectRecord;
  stream: Readable;
  contentType: string;
  size: number | null;
  etag?: string;
};

async function getObject(
  username: string,
  key: string,
  bucket: string = DEFAULT_BUCKET,
): Promise<GetObjectResult | null> {
  const record = await getObjectRecord(username, bucket, key);
  if (!record) return null;

  const driver = getStorageDriver(record.backend);
  const blob = await driver.get(record.backend_id);

  return {
    record,
    stream: blob.stream,
    // Prefer the driver's live headers, fall back to the indexed metadata.
    contentType:
      blob.contentType || record.content_type || "application/octet-stream",
    size: blob.size ?? record.size_bytes ?? null,
    etag: blob.etag ?? record.etag ?? undefined,
  };
}

async function deleteObject(
  username: string,
  key: string,
  bucket: string = DEFAULT_BUCKET,
): Promise<boolean> {
  const record = await getObjectRecord(username, bucket, key);
  if (!record) return false;

  const driver = getStorageDriver(record.backend);
  try {
    await driver.delete(record.backend_id);
  } catch (e) {
    console.warn("Failed to delete object blob", e);
  }

  await deleteObjectRecord(username, bucket, key);

  if (record.size_bytes > 0) {
    await userServices.incrementStorageUsage(username, -record.size_bytes);
  }

  return true;
}

export type ListObjectsParams = {
  prefix?: string;
  limit?: number;
  offset?: number;
  bucket?: string;
};

async function listObjects(username: string, params: ListObjectsParams = {}) {
  const bucket = params.bucket || DEFAULT_BUCKET;
  const limit = Math.min(Math.max(params.limit ?? 100, 1), 1000);
  const offset = Math.max(params.offset ?? 0, 0);

  const { objects, hasMore } = await listObjectRecords({
    ownerUsername: username,
    bucket,
    prefix: params.prefix,
    limit,
    offset,
  });

  return {
    bucket,
    prefix: params.prefix ?? null,
    limit,
    offset,
    hasMore,
    nextOffset: hasMore ? offset + limit : null,
    objects: objects.map((o) => ({
      key: o.object_key,
      size: o.size_bytes,
      contentType: o.content_type,
      etag: o.etag,
      updatedAt: o.updated_at,
    })),
  };
}

/** Metadata-only lookup for HEAD requests — never fetches the blob. */
async function getObjectMeta(
  username: string,
  key: string,
  bucket: string = DEFAULT_BUCKET,
): Promise<ObjectRecord | null> {
  return getObjectRecord(username, bucket, key);
}

async function copyObject(
  username: string,
  sourceKey: string,
  destKey: string,
  bucket: string = DEFAULT_BUCKET,
): Promise<ObjectRecord | null> {
  const source = await getObjectRecord(username, bucket, sourceKey);
  if (!source) return null;

  const billing = await userServices.resolveBillingStatus(username);
  if (billing.blocked) {
    throw new Error(PLAN_EXPIRED);
  }
  const limitBytes = billing.profile.storage_limit_bytes ?? 0;
  const usedBytes = billing.profile.storage_used_bytes ?? 0;

  const existingDest = await getObjectRecord(username, bucket, destKey);
  const oldDestSize = existingDest?.size_bytes ?? 0;

  // Copy size is known up front, so enforce quota before doing the work.
  const delta = source.size_bytes - oldDestSize;
  if (limitBytes > 0 && delta > 0 && usedBytes + delta > limitBytes) {
    throw new Error(STORAGE_LIMIT_EXCEEDED);
  }

  const rootFolderId =
    billing.profile.root_folder_id ||
    (await userServices.ensureRootFolder(username));
  const driver = getStorageDriver(source.backend);

  let put: StoragePutResult;
  if (driver.copy) {
    put = await driver.copy(source.backend_id, {
      container: rootFolderId,
      key: destKey,
      contentType: source.content_type ?? undefined,
    });
  } else {
    // Fallback: stream the source through the app into a new object.
    const blob = await driver.get(source.backend_id);
    put = await driver.put({
      container: rootFolderId,
      key: destKey,
      content: blob.stream,
      contentType: blob.contentType,
    });
  }

  if (existingDest && existingDest.backend_id !== put.backendId) {
    try {
      await getStorageDriver(existingDest.backend).delete(
        existingDest.backend_id,
      );
    } catch (e) {
      console.warn("Failed to delete replaced object blob", e);
    }
  }

  const storedSize = put.size || source.size_bytes;
  const record = await upsertObjectRecord({
    ownerUsername: username,
    bucket,
    objectKey: destKey,
    backend: driver.backend,
    backendId: put.backendId,
    sizeBytes: storedSize,
    contentType: put.contentType ?? source.content_type ?? null,
    etag: put.etag ?? null,
  });

  const finalDelta = storedSize - oldDestSize;
  if (finalDelta !== 0) {
    await userServices.incrementStorageUsage(username, finalDelta);
  }

  return record;
}

const objectService = {
  putObject,
  getObject,
  getObjectMeta,
  copyObject,
  deleteObject,
  listObjects,
};

export default objectService;
