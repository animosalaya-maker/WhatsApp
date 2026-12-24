// Stops a build whose API address could not work on a real phone.
import { pathToFileURL } from "node:url";

export function problemWith(value) {
  const raw = (value ?? "").trim();
  if (!raw) return "EXPO_PUBLIC_API_URL is not set.";
  let url;
  try { url = new URL(raw); } catch { return `Not a valid URL: ${raw}`; }
  if (url.protocol !== "https:") return "The API must use https://.";
  const host = url.hostname;
  if (host === "localhost" || host.endsWith(".localhost") || /^[\d.]+$/.test(host) || host.startsWith("[")) return `Use the public domain, not ${host}.`;
  if (/(^|\.)example\.(com|org|net)$/.test(host)) return `${host} is a placeholder.`;
  if (url.username || url.password || url.search || url.hash) return "The URL must not contain credentials, a query or a fragment.";
  if (url.pathname.replace(/\/+$/, "") !== "/api") return "The URL must end with /api.";
  return null;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const problem = problemWith(process.env.EXPO_PUBLIC_API_URL);
  if (problem) { console.error(problem); process.exit(1); }
  console.log(`API address accepted: ${process.env.EXPO_PUBLIC_API_URL}`);
}
