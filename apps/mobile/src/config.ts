// EXPO_PUBLIC_API_URL is embedded at build time. There is deliberately no default:
// a missing value must be reported, not silently replaced by localhost.
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? "").trim().replace(/\/+$/, "");

export const SOCKET_URL = API_URL.replace(/\/api$/, "") + "/messaging";

/** Public OAuth web client ID. Empty hides the Google button. */
export const GOOGLE_CLIENT_ID = (process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID ?? "").trim();
