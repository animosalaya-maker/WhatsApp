import * as FileSystem from "expo-file-system";
import { useSyncExternalStore } from "react";
import { forgetPush, setPushSound } from "./push";
import { Conversation, Me, Message } from "./types";

/** Settings of this phone. They are not part of the account. */
export type Prefs = { textSize: "small" | "normal" | "large"; lock: boolean; ringtone: boolean; vibration: boolean; callsSeenAt: string; translate: string[]; tipClosed: boolean };
const DEFAULTS: Prefs = { textSize: "normal", lock: false, ringtone: true, vibration: true, callsSeenAt: "", translate: [], tipClosed: false };
export const MESSAGE_SIZE: Record<Prefs["textSize"], number> = { small: 13, normal: 15, large: 19 };

const folder = FileSystem.documentDirectory;
const PREFS = `${folder}prefs.json`;
const LAST = `${folder}last-session.json`;

const read = async <Value>(path: string): Promise<Value | null> => { try { return JSON.parse(await FileSystem.readAsStringAsync(path)) as Value; } catch { return null; } };
const write = (path: string, value: unknown) => FileSystem.writeAsStringAsync(path, JSON.stringify(value)).catch(() => undefined);

let prefs = DEFAULTS;
const listeners = new Set<() => void>();
export const getPrefs = () => prefs;
export function setPrefs(patch: Partial<Prefs>) { prefs = { ...prefs, ...patch }; if (patch.ringtone !== undefined) setPushSound(patch.ringtone); listeners.forEach(listener => listener()); void write(PREFS, prefs); }
export async function loadPrefs() { prefs = { ...DEFAULTS, ...(await read<Partial<Prefs>>(PREFS)) }; listeners.forEach(listener => listener()); }
export const usePrefs = () => useSyncExternalStore(listener => { listeners.add(listener); return () => { listeners.delete(listener); }; }, getPrefs);

/** What was on screen last time, so the app opens with content instead of a waiting screen. */
export type LastSession = { me: Me; conversations: Conversation[] };
export const loadLast = () => read<LastSession>(LAST);
let pending: ReturnType<typeof setTimeout> | null = null;
export function saveLast(value: LastSession) {
  if (pending) clearTimeout(pending);
  pending = setTimeout(() => { pending = null; void write(LAST, { ...value, conversations: value.conversations.slice(0, 60) }); }, 800);
}

/** Recent messages of the chats opened since the app started. */
export const recentMessages = new Map<string, { items: Message[]; hasMore: boolean }>();
export function rememberMessages(id: string, items: Message[], hasMore: boolean) {
  recentMessages.delete(id);
  recentMessages.set(id, { items: items.slice(0, 40), hasMore: hasMore || items.length > 40 });
  if (recentMessages.size > 30) recentMessages.delete(recentMessages.keys().next().value!);
}

/** Nothing of an account may stay after signing out. */
export async function forgetAccount() {
  if (pending) { clearTimeout(pending); pending = null; }
  recentMessages.clear();
  forgetPush();
  setPrefs({ lock: false, callsSeenAt: "", translate: [] });
  await FileSystem.deleteAsync(LAST, { idempotent: true }).catch(() => undefined);
}

const temporary = /^(reel-|frame-|wasl-|DocumentPicker|ImagePicker|AV|c[a-z0-9]{20,}-)/;
async function sizeOf(uri: string): Promise<number> {
  const info = await FileSystem.getInfoAsync(uri).catch(() => null);
  if (!info?.exists) return 0;
  if (!info.isDirectory) return info.size ?? 0;
  const names = await FileSystem.readDirectoryAsync(uri).catch(() => [] as string[]);
  return (await Promise.all(names.map(name => sizeOf(`${uri.replace(/\/?$/, "/")}${name}`)))).reduce((sum, size) => sum + size, 0);
}
const temporaryFiles = async () => (await FileSystem.readDirectoryAsync(FileSystem.cacheDirectory!).catch(() => [] as string[])).filter(name => temporary.test(name)).map(name => FileSystem.cacheDirectory + name);
export const temporarySize = async () => (await Promise.all((await temporaryFiles()).map(sizeOf))).reduce((sum, size) => sum + size, 0);
export async function clearTemporary() { for (const uri of await temporaryFiles()) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined); }
