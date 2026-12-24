/** Fails fast on a misconfigured production deployment instead of failing on the first request. */
export function assertProductionConfig(env: NodeJS.ProcessEnv = process.env) {
  if (env.NODE_ENV !== "production") return;
  const missing = ["DATABASE_URL", "MEDIA_STORAGE_DIR"].filter((name) => !env[name]?.trim());
  if (missing.length) throw new Error(`Missing required production settings: ${missing.join(", ")}`);
}

/** Number of reverse proxies in front of the API. 0 means client-supplied X-Forwarded-For is ignored. */
export function trustedProxyHops(env: NodeJS.ProcessEnv = process.env): number {
  const hops = Number(env.TRUST_PROXY_HOPS ?? 0);
  if (!Number.isInteger(hops) || hops < 0) throw new Error("TRUST_PROXY_HOPS must be a non-negative integer.");
  return hops;
}

/** People who review badge requests, set by the server's settings and never by the app. */
export function isOwner(waslId: string, env: NodeJS.ProcessEnv = process.env): boolean {
  return (env.OWNER_WASL_IDS ?? "").split(",").map((id) => id.trim()).filter(Boolean).includes(waslId);
}
