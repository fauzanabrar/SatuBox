import { Queue } from "bullmq";
import { getRedisConnectionOptions } from "@/lib/queue/redis";

export type UrlUploadJobData = {
  url: string;
  fileName?: string;
  targetFolderId: string;
  uploaderUsername: string;
  storageOwnerUsername: string;
};

export type UrlUploadProgress = {
  state?: "queued" | "uploading" | "completed" | "error";
  uploadedBytes?: number;
  totalBytes?: number | null;
  fileName?: string;
  fileId?: string;
  error?: string;
};

export const URL_UPLOAD_QUEUE_NAME = "url-upload";

type UrlUploadQueue = Queue<
  UrlUploadJobData,
  UrlUploadProgress,
  string,
  UrlUploadJobData,
  UrlUploadProgress,
  string
>;

let urlUploadQueue: UrlUploadQueue | undefined;

export const getUrlUploadQueue = (): UrlUploadQueue => {
  if (!urlUploadQueue) {
    urlUploadQueue = new Queue<
      UrlUploadJobData,
      UrlUploadProgress,
      string,
      UrlUploadJobData,
      UrlUploadProgress,
      string
    >(URL_UPLOAD_QUEUE_NAME, {
      connection: getRedisConnectionOptions(),
      defaultJobOptions: {
        removeOnComplete: { age: 24 * 60 * 60 },
        removeOnFail: { age: 24 * 60 * 60 },
      },
    });
  }

  return urlUploadQueue;
};
