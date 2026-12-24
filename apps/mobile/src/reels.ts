import * as FileSystem from "expo-file-system";
import { api, ApiError } from "./api";
import { API_URL } from "./config";

export type ReelAuthor = { waslId: string; username: string | null; displayName: string | null; avatarUrl: string | null; verified?: boolean; following: boolean };
export type Reel = {
  id: string; caption: string | null; durationMs: number; width: number; height: number; createdAt: string; videoUrl: string; coverUrl: string;
  likes: number; comments: number; views: number; liked: boolean; saved: boolean; mine: boolean; hidden: boolean; author: ReelAuthor;
};
export type ReelPage = { items: Reel[]; hasMore: boolean };
export type ReelStats = { reels: number; followers: number; following: number; followedByMe: boolean };
export type ReelComment = { id: string; body: string; createdAt: string; canDelete: boolean; author: Omit<ReelAuthor, "following"> };
export type Feed = "all" | "following" | "trending" | "saved";

export const authorName = (author: Pick<ReelAuthor, "displayName" | "username">) => author.displayName || (author.username ? `@${author.username}` : "مستخدم");
export const count = (value: number) => (value < 1000 ? String(value) : value < 1_000_000 ? `${(value / 1000).toFixed(value < 10_000 ? 1 : 0).replace(/\.0$/, "")}K` : `${(value / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`);

const CHUNK = 2 * 1024 * 1024;
const RETRIES = 5;
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Sends the video in pieces, so a weak connection repeats only the last piece. */
export async function publishReel(token: string, input: { video: string; cover: string; caption: string; width: number; height: number }, onProgress: (share: number) => void, cancelled: () => boolean) {
  const info = await FileSystem.getInfoAsync(input.video);
  if (!info.exists || !info.size) throw new Error("ملف الفيديو غير موجود.");
  const { uploadId, maxBytes } = await api<{ uploadId: string; maxBytes: number }>("/reels/uploads", token, { method: "POST" });
  if (info.size > maxBytes) throw new Error("الفيديو كبير جداً. قصّره قليلاً.");
  const piece = `${FileSystem.cacheDirectory}reel-piece-${uploadId}`;
  try {
    for (let offset = 0, failures = 0; offset < info.size;) {
      if (cancelled()) throw new Error("أُلغي النشر.");
      const data = await FileSystem.readAsStringAsync(input.video, { encoding: FileSystem.EncodingType.Base64, position: offset, length: Math.min(CHUNK, info.size - offset) });
      await FileSystem.writeAsStringAsync(piece, data, { encoding: FileSystem.EncodingType.Base64 });
      let status = 0, body: { received?: number } = {};
      try {
        const result = await FileSystem.uploadAsync(`${API_URL}/reels/uploads/${uploadId}?offset=${offset}`, piece, {
          httpMethod: "PUT", uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
        });
        status = result.status;
        try { body = JSON.parse(result.body); } catch { /* not from the API */ }
      } catch { /* no connection */ }
      // 409 tells how much the server really has.
      if ((status === 200 || status === 409) && typeof body.received === "number" && body.received !== offset) { offset = body.received; failures = 0; onProgress(offset / info.size); continue; }
      if (status === 401 || status === 404) throw new ApiError("توقف الرفع. حاول النشر من جديد.", status);
      failures += 1;
      if (failures > RETRIES) throw new ApiError("انقطع الرفع. تحقق من الإنترنت وحاول مجدداً.", status);
      await pause(1000 * 2 ** failures);
    }
    const form = new FormData();
    form.append("uploadId", uploadId);
    form.append("caption", input.caption);
    form.append("width", String(input.width));
    form.append("height", String(input.height));
    form.append("cover", { uri: input.cover, name: "cover.jpg", type: "image/jpeg" } as any);
    return await api<{ id: string }>("/reels", token, { method: "POST", body: form });
  } finally { await FileSystem.deleteAsync(piece, { idempotent: true }).catch(() => undefined); }
}

export async function deleteLocal(...uris: (string | null | undefined)[]) {
  for (const uri of uris) if (uri?.startsWith("file:")) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);
}
