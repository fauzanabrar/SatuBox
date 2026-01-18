import type { ConnectionOptions } from "bullmq";

export const getRedisConnectionOptions = (): ConnectionOptions => {
  const redisUrl = process.env.REDIS_URL?.trim();
  if (!redisUrl) {
    throw new Error("REDIS_URL is not defined");
  }

  return {
    url: redisUrl,
    maxRetriesPerRequest: null,
  };
};
