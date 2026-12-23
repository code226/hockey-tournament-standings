import { Redis } from "@upstash/redis";

let cachedClient: Redis | null = null;
let cachedEnvKey: string | null = null;

function resolveUpstashCredentials(): { url: string; token: string } | null {
  const url = (
    process.env.UPSTASH_REDIS_REST_URL ??
    process.env.KV_REST_API_URL ??
    ""
  ).trim();
  const token = (
    process.env.UPSTASH_REDIS_REST_TOKEN ??
    process.env.KV_REST_API_TOKEN ??
    ""
  ).trim();
  if (!url || !token) {
    return null;
  }
  return { url, token };
}

/**
 * Returns true when Upstash Redis REST credentials are configured in the server environment
 * (supporting both UPSTASH_REDIS_REST_* and Vercel Marketplace's KV_REST_API_* env vars).
 */
export function isUpstashRedisConfigured(): boolean {
  return resolveUpstashCredentials() !== null;
}

/**
 * Lazy-initialized Upstash Redis client.
 * Safe at Next.js build time: returns null when env vars are unset instead of throwing,
 * and avoids Proxy wrappers.
 */
export function getRedisClient(): Redis | null {
  const creds = resolveUpstashCredentials();
  if (!creds) {
    return null;
  }

  const envKey = `${creds.url}|${creds.token}`;
  if (!cachedClient || cachedEnvKey !== envKey) {
    cachedClient = new Redis({ url: creds.url, token: creds.token });
    cachedEnvKey = envKey;
  }

  return cachedClient;
}

/**
 * Test helper to clear the cached singleton between environment switches.
 */
export function resetRedisClientForTesting(): void {
  cachedClient = null;
  cachedEnvKey = null;
}
