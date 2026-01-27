import type { ConnectionOptions } from "bullmq";
import { getEnvironment } from "@/lib/config/environment";

export const getRedisConnectionOptions = (): ConnectionOptions => {
  const env = getEnvironment();

  // Try environment-specific REDIS_URL first
  let redisUrl = process.env[`REDIS_URL_${env.toUpperCase()}`]?.trim();

  // Fall back to generic REDIS_URL
  if (!redisUrl) {
    redisUrl = process.env.REDIS_URL?.trim();
  }

  if (!redisUrl) {
    throw new Error(
      `REDIS_URL is not defined for environment: ${env}. ` +
        `Set REDIS_URL or REDIS_URL_${env.toUpperCase()} environment variable.`,
    );
  }

  return {
    url: redisUrl,
    maxRetriesPerRequest: null,
  };
};
