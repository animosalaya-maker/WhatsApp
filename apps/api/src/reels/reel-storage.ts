import { FileHandle, mkdir, open, readdir, rename, stat, statfs, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

export const MAX_REEL_BYTES = 80 * 1024 * 1024;
export const MAX_CHUNK_BYTES = 4 * 1024 * 1024;
/** The disk is shared with other projects, so reels stop long before it is full. */
const MIN_FREE_BYTES = 5 * 1024 ** 3;
const UPLOAD_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export const reelsRoot = () => process.env.REELS_STORAGE_DIR || "/var/lib/wasl/reels";
const uploadsRoot = () => join(reelsRoot(), "uploads");

export async function hasRoom() {
  await mkdir(uploadsRoot(), { recursive: true, mode: 0o750 });
  const disk = await statfs(reelsRoot());
  return disk.bavail * disk.bsize > MIN_FREE_BYTES;
}

/** The owner is part of the file name, so nobody can continue another person's upload. */
function partPath(userId: string, uploadId: string) {
  return UPLOAD_ID.test(uploadId) ? join(uploadsRoot(), `${userId}.${uploadId}.part`) : null;
}

export async function beginUpload(userId: string) {
  // One unfinished upload per person.
  for (const name of await readdir(uploadsRoot())) if (name.startsWith(`${userId}.`)) await unlink(join(uploadsRoot(), name)).catch(() => undefined);
  const uploadId = randomUUID();
  await (await open(partPath(userId, uploadId)!, "wx", 0o640)).close();
  return uploadId;
}

/** Stores a piece and returns how much has arrived. Repeating a piece after a lost reply is harmless. */
export async function writeChunk(userId: string, uploadId: string, offset: number, data: Buffer): Promise<{ received: number; accepted: boolean } | null> {
  const path = partPath(userId, uploadId);
  const file = path && (await open(path, "r+").catch(() => null));
  if (!file) return null;
  try {
    const { size } = await file.stat();
    if (offset > size) return { received: size, accepted: false };
    if (offset + data.length <= size) return { received: size, accepted: true };
    if (offset + data.length > MAX_REEL_BYTES) return { received: size, accepted: false };
    await file.write(data, 0, data.length, offset);
    return { received: offset + data.length, accepted: true };
  } finally { await file.close(); }
}

export async function inspectUpload(userId: string, uploadId: string) {
  const path = partPath(userId, uploadId);
  const file = path && (await open(path, "r").catch(() => null));
  if (!path || !file) return null;
  try { return { path, size: (await file.stat()).size, video: await readMp4(file) }; } finally { await file.close(); }
}

export async function keepUpload(path: string) {
  const key = `${randomUUID()}.mp4`;
  await rename(path, join(reelsRoot(), key));
  return key;
}

export async function removeFiles(...keys: string[]) {
  for (const key of keys) await unlink(join(reelsRoot(), key)).catch(() => undefined);
}

export async function removeStaleUploads(olderThanMs = 24 * 3_600_000) {
  for (const name of await readdir(uploadsRoot()).catch(() => [] as string[])) {
    const path = join(uploadsRoot(), name);
    const info = await stat(path).catch(() => null);
    if (info && Date.now() - info.mtimeMs > olderThanMs) await unlink(path).catch(() => undefined);
  }
}

/** Reads the box structure of an MP4 file: it must be complete, and its own header states the duration. */
export async function readMp4(file: Pick<FileHandle, "read" | "stat">): Promise<{ durationMs: number } | null> {
  const { size } = await file.stat();
  const at = async (position: number, length: number) => {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await file.read(buffer, 0, length, position);
    return bytesRead === length ? buffer : null;
  };
  const box = async (position: number, end: number) => {
    const head = position + 8 <= end ? await at(position, 8) : null;
    if (!head) return null;
    let length = head.readUInt32BE(0), header = 8;
    if (length === 1) { const large = await at(position + 8, 8); if (!large) return null; length = Number(large.readBigUInt64BE(0)); header = 16; }
    if (length === 0) length = end - position;
    return length >= header && position + length <= end ? { type: head.toString("latin1", 4, 8), body: position + header, next: position + length } : null;
  };
  let position = 0, durationMs = 0, media = false;
  for (let count = 0; position < size; count += 1) {
    const current = count < 200 ? await box(position, size) : null;
    if (!current || (count === 0 && current.type !== "ftyp")) return null;
    if (current.type === "mdat") media = true;
    if (current.type === "moov") {
      for (let inner = current.body, n = 0; inner < current.next && n < 50; n += 1) {
        const child = await box(inner, current.next);
        if (!child) return null;
        if (child.type === "mvhd") {
          const data = await at(child.body, 32);
          if (!data) return null;
          const [scale, duration] = data[0] === 1 ? [data.readUInt32BE(20), Number(data.readBigUInt64BE(24))] : [data.readUInt32BE(12), data.readUInt32BE(16)];
          if (scale) durationMs = Math.round((duration / scale) * 1000);
        }
        inner = child.next;
      }
    }
    position = current.next;
  }
  return media && durationMs > 0 ? { durationMs } : null;
}
