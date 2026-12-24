import { AppState, PermissionsAndroid, Platform, Vibration } from "react-native";
import { getPrefs } from "./store";
import { requireOptionalNativeModule } from "expo-modules-core";
import InCallManager from "react-native-incall-manager";

type NativeCallService = { start(title: string, text: string): void; stop(): void; showIncoming(title: string, text: string): void; hideIncoming(): void; waitingTone(on: boolean): void };
const service = requireOptionalNativeModule<NativeCallService>("CallService");

/** Asks once for what makes calls pleasant. A refusal never prevents the call. */
export async function prepareCallPermissions() {
  if (Platform.OS !== "android") return;
  const version = Number(Platform.Version);
  const wanted = [
    ...(version >= 33 ? [PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS] : []),
    ...(version >= 31 ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT] : []),
  ];
  if (wanted.length) await PermissionsAndroid.requestMultiple(wanted).catch(() => undefined);
}

/** Sound routing and notices are helpers: if the phone refuses one, the call goes on. */
const safely = (action: () => void) => { try { action(); } catch (error) { console.warn("WASL call helper failed", error); } };

export const callAudio = {
  begin(video: boolean, ringback: boolean) { safely(() => InCallManager.start({ media: video ? "video" : "audio", ringback: ringback ? "_DTMF_" : "" })); },
  answered() { safely(() => InCallManager.stopRingback()); },
  speaker(on: boolean) { safely(() => InCallManager.setForceSpeakerphoneOn(on)); },
  end() { safely(() => InCallManager.stop()); },
};

export const callNotice = {
  ring(name: string, video: boolean) {
    const { ringtone, vibration } = getPrefs();
    if (ringtone) safely(() => InCallManager.startRingtone("_DEFAULT_", (vibration ? [0, 1000, 1500] : null) as number[], "", 45));
    else if (vibration) Vibration.vibrate([0, 1000, 1500], true);
    if (AppState.currentState !== "active") safely(() => service?.showIncoming(name, video ? "مكالمة فيديو واردة" : "مكالمة صوتية واردة"));
  },
  /** A second call only beeps in the ear. */
  waiting() { safely(() => service?.waitingTone(true)); if (getPrefs().vibration) Vibration.vibrate([0, 250, 150, 250]); },
  stopRinging() { safely(() => service?.waitingTone(false)); Vibration.cancel(); safely(() => InCallManager.stopRingtone()); safely(() => service?.hideIncoming()); },
  ongoing(name: string) { safely(() => service?.start(name, "مكالمة جارية على وصل")); },
  finished() { safely(() => service?.stop()); },
};
