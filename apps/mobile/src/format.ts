import { ATTACHMENT_BODY, attachmentsOf, Message } from "./types";

const two = (value: number) => String(value).padStart(2, "0");
const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
const daysAgo = (date: Date) => Math.round((startOfDay(new Date()) - startOfDay(date)) / 86_400_000);

export const clock = (value: string) => { const date = new Date(value); return `${two(date.getHours())}:${two(date.getMinutes())}`; };
export const calendarDate = (value: string) => { const date = new Date(value); return `${date.getDate()}/${date.getMonth() + 1}/${date.getFullYear()}`; };
export const dayKey = (value: string) => String(startOfDay(new Date(value)));

export function dayLabel(value: string) {
  const days = daysAgo(new Date(value));
  return days <= 0 ? "اليوم" : days === 1 ? "أمس" : calendarDate(value);
}

export const listTime = (value: string) => (daysAgo(new Date(value)) <= 0 ? clock(value) : dayLabel(value));

export const duration = (ms: number) => { const seconds = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(seconds / 60)}:${two(seconds % 60)}`; };

export const fileSize = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

export function lastSeen(value: string | null) {
  if (!value) return "";
  const days = daysAgo(new Date(value));
  return `آخر ظهور ${days <= 0 ? "اليوم" : days === 1 ? "أمس" : calendarDate(value)} ${clock(value)}`;
}

export function preview(message?: Message | null) {
  if (!message) return "ابدأ المحادثة الآن";
  if (message.body !== ATTACHMENT_BODY) return message.body;
  const type = attachmentsOf(message)[0]?.mimeType ?? "";
  return type.startsWith("audio/") ? "🎤 رسالة صوتية" : type.startsWith("image/") ? "📷 صورة" : "📄 ملف";
}
