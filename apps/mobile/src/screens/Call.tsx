import React, { useEffect, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Ionicons, MaterialCommunityIcons } from "@expo/vector-icons";
import { CallEngine, CallState } from "../call";
import { Avatar, IconName, T } from "../components/ui";
import { duration } from "../format";
import { colors, fonts } from "../theme";
import { handle } from "../types";
import { RTCView } from "../webrtc";

export function CallScreen({ call, engine, token, notify }: { call: CallState; engine: CallEngine; token: string; notify: (message: string) => void }) {
  const [now, setNow] = useState(Date.now());
  const [controls, setControls] = useState(true);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const showRemote = call.phase === "active" && !!call.remote && call.peerCamera;
  const visible = controls || !showRemote;
  const run = (action: Promise<string | null>) => { void action.then(problem => { if (problem) notify(problem); }); };

  const status = call.phase === "ended" ? call.message
    : call.phase === "incoming" ? (call.video ? "مكالمة فيديو واردة" : "مكالمة صوتية واردة")
    : call.phase === "outgoing" ? "يرنّ…"
    : call.phase === "connecting" ? "جارٍ الاتصال…"
    : call.reconnecting ? "جارٍ إعادة الاتصال…"
    : duration(now - (call.connectedAt ?? now));

  return (
    <View style={styles.page}>
      {call.remote && <View style={[StyleSheet.absoluteFill, !showRemote && { opacity: 0 }]} pointerEvents="none">
        <RTCView streamURL={(call.remote as any).toURL()} style={{ flex: 1 }} objectFit={call.peerSharing ? "contain" : "cover"} zOrder={0} />
      </View>}
      <Pressable accessibilityLabel="إظهار أزرار المكالمة أو إخفاؤها" style={StyleSheet.absoluteFill} onPress={() => setControls(value => !value)} />
      {!showRemote && <View style={styles.center} pointerEvents="none">
        <View style={styles.ring}><Avatar name={call.peer.name} path={call.peer.avatarUrl} token={token} size={132} /></View>
        <T style={styles.name}>{call.peer.name}</T>
        {!!call.peer.username && <T style={{ color: colors.muted }}>{handle(call.peer.username)}</T>}
        <T accessibilityLiveRegion="polite" style={styles.status}>{status}</T>
        {call.peerMuted && call.phase === "active" && <T style={styles.hint}>الميكروفون مكتوم عند الطرف الآخر</T>}
        {call.sharing && <T style={{ color: colors.accent }}>أنت تشارك شاشتك</T>}
        {call.phase === "connecting" && <ActivityIndicator color={colors.accent} />}
      </View>}
      {showRemote && visible && <View style={styles.top} pointerEvents="none">
        <T style={styles.topName}>{call.peer.name}</T>
        <T style={{ fontSize: 13 }}>{status}{call.peerMuted ? " · مكتوم" : ""}{call.peerSharing ? " · يشارك شاشته" : ""}{call.sharing ? " · أنت تشارك شاشتك" : ""}</T>
      </View>}
      {call.camera && call.local && <View style={styles.preview} pointerEvents="none">
        <RTCView streamURL={(call.local as any).toURL()} style={{ flex: 1 }} objectFit="cover" mirror zOrder={1} />
      </View>}
      {call.phase === "incoming" ? (
        <View style={[styles.bar, styles.incoming]}>
          <Round icon={call.video ? "videocam" : "call"} label="رد" color="#1fbf6b" onPress={() => { void engine.accept(); }} large />
          <Round icon="call" label="رفض" color={colors.danger} rotate onPress={() => engine.hangUp()} large />
        </View>
      ) : call.phase !== "ended" && visible ? (
        <View style={styles.panel}>
          <View style={styles.bar}>
            <Round icon={call.muted ? "mic-off" : "mic"} label={call.muted ? "إلغاء الكتم" : "كتم"} active={call.muted} onPress={() => engine.toggleMute()} />
            <Round icon={call.speaker ? "volume-high" : "volume-medium"} label="مكبّر" active={call.speaker} onPress={() => engine.toggleSpeaker()} />
            <Round icon={call.camera ? "videocam" : "videocam-off"} label="الكاميرا" active={call.camera} disabled={call.busyMedia || call.phase === "outgoing"} onPress={() => run(engine.toggleCamera())} />
            {call.camera && <Round icon="camera-reverse" label="تبديل" onPress={() => engine.flipCamera()} />}
            <Round share icon="phone-portrait" label={call.sharing ? "إيقاف" : "الشاشة"} active={call.sharing} disabled={call.busyMedia || call.phase !== "active"} onPress={() => run(engine.toggleShare())} />
          </View>
          <Round icon="call" label="إنهاء" color={colors.danger} rotate large onPress={() => engine.hangUp()} />
        </View>
      ) : null}
    </View>
  );
}

function Round({ icon, label, onPress, active, color, rotate, large, disabled, share }: {
  icon: IconName; label: string; onPress: () => void; active?: boolean; color?: string; rotate?: boolean; large?: boolean; disabled?: boolean; share?: boolean;
}) {
  const size = large ? 68 : 54;
  const tint = color ? "#fff" : active ? colors.onAccent : colors.text;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active, disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => ({ alignItems: "center", gap: 4, opacity: disabled ? 0.35 : pressed ? 0.7 : 1 })}>
      <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center", backgroundColor: color ?? (active ? colors.accent : "rgba(40,56,63,0.92)") }}>
        {share ? <MaterialCommunityIcons name={active ? "monitor-off" : "monitor-share"} size={25} color={tint} />
          : <Ionicons name={icon} size={large ? 30 : 24} color={tint} style={rotate && { transform: [{ rotate: "135deg" }] }} />}
      </View>
      <T style={{ fontSize: 11 }}>{label}</T>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.background, zIndex: 50, elevation: 50 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 6, paddingBottom: 190 },
  ring: { padding: 5, borderRadius: 80, borderWidth: 3, borderColor: colors.accent, marginBottom: 12 },
  name: { fontFamily: fonts.bold, fontSize: 25, lineHeight: 40 },
  status: { fontSize: 16, color: colors.muted, textAlign: "center", paddingHorizontal: 30 },
  hint: { fontSize: 12, color: colors.muted },
  top: { position: "absolute", top: 0, start: 0, end: 0, padding: 14, backgroundColor: "rgba(3,7,9,0.55)" },
  topName: { fontFamily: fonts.bold, fontSize: 18 },
  preview: { position: "absolute", top: 76, end: 14, width: 104, height: 152, borderRadius: 16, overflow: "hidden", borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.raised },
  panel: { position: "absolute", bottom: 0, start: 0, end: 0, alignItems: "center", gap: 14, paddingTop: 16, paddingBottom: 24, backgroundColor: "rgba(3,7,9,0.6)" },
  incoming: { position: "absolute", bottom: 40, start: 0, end: 0 },
  bar: { flexDirection: "row", alignSelf: "stretch", justifyContent: "space-evenly", paddingBottom: 6 },
});
