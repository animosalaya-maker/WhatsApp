import * as FileSystem from "expo-file-system";
import { requireOptionalNativeModule } from "expo-modules-core";
import { API_URL } from "./config";
import { Attachment } from "./types";

type NativePhone = { saveToGallery(uri: string, name: string, mimeType: string): Promise<void>; blockScreenshots(on: boolean): void; translate(text: string, target: string): Promise<string | null> };
const phone = requireOptionalNativeModule<NativePhone>("CallService");

const safeName = (name: string) => name.replace(/[^\p{L}\p{N}._-]/gu, "_");
export async function download(conversationId: string, file: Attachment, token: string) {
  const target = `${FileSystem.cacheDirectory}${file.id}-${safeName(file.originalName)}`;
  const result = await FileSystem.downloadAsync(`${API_URL}/conversations/${conversationId}/attachments/${file.id}`, target, { headers: { Authorization: `Bearer ${token}` } });
  if (result.status !== 200) throw new Error("تعذّر تنزيل الملف");
  return result.uri;
}

export async function saveImage(conversationId: string, file: Attachment, token: string) {
  if (!phone) throw new Error("الحفظ غير متاح على هذا الجهاز.");
  const extension = file.mimeType === "image/png" ? "png" : file.mimeType === "image/webp" ? "webp" : "jpg";
  await phone.saveToGallery(await download(conversationId, file, token), `WASL-${file.id}.${extension}`, file.mimeType);
}

export function blockScreenshots(on: boolean) { try { phone?.blockScreenshots(on); } catch { /* not supported */ } }

const translations = new Map<string, Promise<string | null>>();
/** Arabic text of a message, or null when it already is Arabic or cannot be translated. */
export function toArabic(id: string, text: string) {
  const key = `${id}:${text}`;
  let value = translations.get(key);
  if (!value) {
    value = phone ? phone.translate(text, "ar") : Promise.resolve(null);
    translations.set(key, value);
    value.catch(() => translations.delete(key));
  }
  return value;
}
