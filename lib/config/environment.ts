/**
 * Environment detection and configuration
 * Supports: development, staging, production
 */

export type Environment = "development" | "staging" | "production";

/**
 * Get current environment
 * Priority: VERCEL_ENV (Vercel) → APP_ENV (VPS worker) → development (default)
 */
export function getEnvironment(): Environment {
  const vercelEnv = process.env.VERCEL_ENV;
  if (vercelEnv) return vercelEnv as Environment;

  const appEnv = process.env.APP_ENV;
  if (appEnv) return appEnv as Environment;

  return "development";
}

/**
 * Get environment-specific variable
 * Checks for {varName}_{ENVIRONMENT} first, then falls back to {varName}
 */
export function getEnvVar(varName: string): string | undefined {
  const env = getEnvironment();
  const envSpecificKey = `${varName}_${env.toUpperCase()}`;

  return process.env[envSpecificKey] || process.env[varName];
}

/**
 * Assert that a required environment variable exists
 */
export function assertEnvVar(varName: string): string {
  const value = getEnvVar(varName);
  if (!value) {
    throw new Error(`Required environment variable not found: ${varName}`);
  }
  return value;
}

/**
 * Check if running in production
 */
export function isProduction(): boolean {
  return getEnvironment() === "production";
}

/**
 * Check if running in staging
 */
export function isStaging(): boolean {
  return getEnvironment() === "staging";
}

/**
 * Check if running in development
 */
export function isDevelopment(): boolean {
  return getEnvironment() === "development";
}

const environmentConfig = {
  getEnvironment,
  getEnvVar,
  assertEnvVar,
  isProduction,
  isStaging,
  isDevelopment,
};

export default environmentConfig;
