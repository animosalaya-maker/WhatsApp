import { requireOptionalNativeModule } from "expo-modules-core";
import { PermissionsAndroid, Platform } from "react-native";
import { api } from "./api";
import { API_URL } from "./config";

export type Launch = { call?: string; answer?: boolean; chat?: string } | null;
type NativePush = {
  registerPush(config: Record<string, string>, api: string): Promise<string>; pushKey(key: string | null): void; pushSound(on: boolean): void;
  callHandled(id: string | null): void; clearMessages(chat: string): void; isLocked(): boolean; leaveLockScreen(): void; takeLaunch(): Launch;
};
const native = requireOptionalNativeModule<NativePush>("CallService");
const safely = <Value>(action: () => Value, otherwise: Value): Value => { try { return action(); } catch { return otherwise; } };

let registered = false;
/** True when a closed or sleeping app is rung by a notification, so the app itself must not ring as well. */
export const pushActive = () => registered;

/** Without it the app works as before, only while it is open. */
export async function registerPush(token: string) {
  if (!native || Platform.OS !== "android") return;
  if (Number(Platform.Version) >= 33) await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS).catch(() => undefined);
  const config = await api<Record<string, string>>("/push/config", token);
  const address = await native.registerPush(config, API_URL);
  native.pushKey((await api<{ key: string }>("/push/token", token, { method: "POST", body: JSON.stringify({ token: address }) })).key);
  registered = true;
}

export function forgetPush() { registered = false; safely(() => native?.pushKey(null), undefined); }
export const setPushSound = (on: boolean) => safely(() => native?.pushSound(on), undefined);
export const callHandled = (id: string | null) => safely(() => native?.callHandled(id), undefined);
export const clearMessages = (chat: string) => safely(() => native?.clearMessages(chat), undefined);
export const phoneLocked = () => safely(() => native?.isLocked() ?? false, false);
export const leaveLockScreen = () => safely(() => native?.leaveLockScreen(), undefined);
export const takeLaunch = (): Launch => safely(() => native?.takeLaunch() ?? null, null);
