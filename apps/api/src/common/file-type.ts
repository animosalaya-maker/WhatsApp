export type DetectedFile = { mimeType: string; extension: string };

const AUDIO_BRANDS = new Set(["M4A ", "mp42", "mp41", "isom", "iso2", "3gp4", "3gp5"]);

/** Identifies images by their first bytes; client-supplied names and MIME types are never trusted. */
export function detectImage(buffer: Buffer): DetectedFile | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { mimeType: "image/jpeg", extension: "jpg" };
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mimeType: "image/png", extension: "png" };
  if (buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") return { mimeType: "image/webp", extension: "webp" };
  return null;
}

export function detectVoice(buffer: Buffer): DetectedFile | null {
  if (buffer.length < 12 || buffer.toString("ascii", 4, 8) !== "ftyp") return null;
  return AUDIO_BRANDS.has(buffer.toString("ascii", 8, 12)) ? { mimeType: "audio/mp4", extension: "m4a" } : null;
}
