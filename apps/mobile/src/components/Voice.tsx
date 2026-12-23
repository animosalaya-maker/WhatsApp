import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Audio, AVPlaybackStatus } from "expo-av";
import { duration } from "../format";
import { leftToRight } from "../physical";
import { colors } from "../theme";
import { Attachment } from "../types";
import { mediaSource, T } from "./ui";

const BARS = 30;
// Decorative but stable per message: the real waveform is not stored.
const barsFor = (seed: string) => Array.from({ length: BARS }, (_, i) => 5 + ((seed.charCodeAt(i % seed.length) * (i + 7)) % 19));

let stopCurrent: (() => void) | null = null;

export function VoicePlayer({ attachment, conversationId, token, onError }: { attachment: Attachment; conversationId: string; token: string; onError: (message: string) => void }) {
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
  const [position, setPosition] = useState(0);
  const sound = useRef<Audio.Sound | null>(null);
  const mounted = useRef(true);
  const total = attachment.durationMs || 1;

  const pause = () => { void sound.current?.pauseAsync().catch(() => undefined); if (mounted.current) setState("idle"); };
  useEffect(() => () => {
    mounted.current = false;
    if (stopCurrent === pauseRef.current) stopCurrent = null;
    void sound.current?.unloadAsync().catch(() => undefined);
  }, []);
  const pauseRef = useRef(pause);

  const onStatus = (status: AVPlaybackStatus) => {
    if (!mounted.current || !status.isLoaded) return;
    setPosition(status.didJustFinish ? 0 : status.positionMillis);
    if (status.didJustFinish) { setState("idle"); void sound.current?.stopAsync().catch(() => undefined); }
  };

  async function toggle() {
    if (state === "loading") return;
    if (state === "playing") return pause();
    if (stopCurrent !== pauseRef.current) stopCurrent?.();
    stopCurrent = pauseRef.current;
    setState("loading");
    try {
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true });
      if (!sound.current) {
        const created = await Audio.Sound.createAsync(mediaSource(`/conversations/${conversationId}/attachments/${attachment.id}`, token), { progressUpdateIntervalMillis: 150 }, onStatus);
        if (!mounted.current) { await created.sound.unloadAsync(); return; }
        sound.current = created.sound;
      }
      await sound.current.playAsync();
      if (mounted.current) setState("playing");
    } catch {
      if (mounted.current) { setState("idle"); onError("تعذّر تشغيل الرسالة الصوتية."); }
    }
  }

  return (
    <View style={styles.row}>
      <Pressable accessibilityRole="button" accessibilityLabel={state === "playing" ? "إيقاف مؤقت" : "تشغيل الرسالة الصوتية"} onPress={toggle} style={styles.play}>
        {state === "loading" ? <ActivityIndicator color={colors.text} /> : <Ionicons name={state === "playing" ? "pause" : "play"} size={24} color={colors.text} />}
      </Pressable>
      <View style={styles.bars}>
        {barsFor(attachment.id).map((height, index) => (
          <View key={index} style={{ width: 3, height, borderRadius: 2, backgroundColor: position > 0 && index / BARS <= position / total ? colors.accent : "#6f9491" }} />
        ))}
      </View>
      <T style={styles.time}>{duration(position || total)}</T>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 8, minWidth: 230 },
  play: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  // Time runs left to right, like the numbers beside it.
  bars: { flex: 1, height: 28, flexDirection: leftToRight, alignItems: "center", justifyContent: "space-between" },
  time: { fontSize: 11, color: colors.muted },
});
