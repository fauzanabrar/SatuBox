import type { StorageDriver } from "./driver";
import { driveDriver } from "./drive-driver";

/**
 * Storage driver factory. Today only Google Drive is wired up; add an S3
 * driver here (keyed by `STORAGE_BACKEND` or a per-object `backend` value)
 * to migrate the heavy path off Drive without changing the object API.
 */
export function getStorageDriver(backend?: string): StorageDriver {
  const target = backend || process.env.STORAGE_BACKEND || "gdrive";

  switch (target) {
    case "gdrive":
      return driveDriver;
    default:
      throw new Error(`Unknown storage backend: ${target}`);
  }
}

export type {
  StorageDriver,
  StoragePutInput,
  StoragePutResult,
  StorageGetResult,
} from "./driver";
