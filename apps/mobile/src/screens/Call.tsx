import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, PanResponder, Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { CallEngine, CallState } from "../call";
import { Action, Sheet } from "../components/Sheet";
import { Avatar, IconName, T } from "../components/ui";
import { duration } from "../format";
import { colors, fonts } from "../theme";
import { handle } from "../types";
import { RTCView } from "../webrtc";

const kind = (call: CallState) => (call.video ? "مكالمة فيديو واردة" : "مكالمة صوتية واردة");
function describe(call: CallState, now: number) {
  switch (call.phase) {
    case "ended": return call.message;
    case "incoming": return kind(call);
    case "outgoing": return !call.ringing ? "جارٍ الاتصال…" : call.calleeBusy ? "في مكالمة أخرى، يرنّ…" : "يرنّ…";
    case "connecting": return "جارٍ التوصيل…";
    default: return call.reconnecting ? "جارٍ إعادة الاتصال…" : call.held ? "معلّقة" : call.peerHeld ? "وضعك في الانتظار" : duration(now - (call.connectedAt ?? now));
  }
}
function useNow() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  return now;
}

/** The notice of a new call above whatever is open, with answer and decline. */
export function IncomingBanner({ call, token, second, onAnswer, onDecline, onOpen }: { call: CallState; token: string; second?: boolean; onAnswer: () => void; onDecline: () => void; onOpen?: () => void }) {
  const slide = useRef(new Animated.Value(-160)).current;
  useEffect(() => { Animated.spring(slide, { toValue: 0, useNativeDriver: true, bounciness: 4 }).start(); }, [slide]);
  return (
    <Animated.View accessibilityLiveRegion="assertive" style={[styles.banner, { transform: [{ translateY: slide }] }]}>
      <Pressable accessibilityRole="button" accessibilityLabel="فتح المكالمة" disabled={!onOpen} onPress={onOpen} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Avatar name={call.peer.name} path={call.peer.avatarUrl} token={token} size={50} />
        <View style={{ flex: 1 }}>
          <T numberOfLines={1} style={{ fontFamily: fonts.bold, fontSize: 16 }}>{call.peer.name}<T style={{ fontSize: 12, color: colors.muted }}> • وصل • الآن</T></T>
          <T style={{ fontSize: 13 }}>{call.video ? "📹" : "📞"} {second ? "مكالمة ثانية واردة" : kind(call)}</T>
        </View>
      </Pressable>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Pill title="رفض" icon="call" rotate color={colors.danger} onPress={onDecline} />
        <Pill title={call.video ? "فيديو" : "رد"} icon={call.video ? "videocam" : "call"} color="#1fbf6b" onPress={onAnswer} />
      </View>
    </Animated.View>
  );
}
function Pill({ title, icon, color, rotate, onPress }: { title: string; icon: IconName; color: string; rotate?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={({ pressed }) => [styles.pill, { backgroundColor: color, opacity: pressed ? 0.7 : 1 }]}><Ionicons name={icon} size={18} color="#fff" style={rotate && { transform: [{ rotate: "135deg" }] }} /><T style={{ fontFamily: fonts.bold, color: "#fff" }}>{title}</T></Pressable>;
}

/** The strip that leads back to a call while other screens are used. */
export function CallStrip({ call, onOpen }: { call: CallState; onOpen: () => void }) {
  const now = useNow();
  return <Pressable accessibilityRole="button" accessibilityLabel="العودة إلى المكالمة" onPress={onOpen} style={styles.strip}><Ionicons name={call.video ? "videocam" : "call"} size={16} color={colors.onAccent} /><T numberOfLines={1} style={{ flex: 1, fontFamily: fonts.bold, color: colors.onAccent }}>{call.peer.name}</T><T style={{ color: colors.onAccent }}>{describe(call, now)}</T></Pressable>;
}

export function CallScreen({ call, other, engine, token, notify, onMinimize }: { call: CallState; other: CallState | null; engine: CallEngine; token: string; notify: (message: string) => void; onMinimize: () => void }) {
  const now = useNow();
  const { width, height } = useWindowDimensions();
  const [controls, setControls] = useState(true);
  const [menu, setMenu] = useState(false);
  const [answering, setAnswering] = useState(false);
  const showRemote = call.phase === "active" && !!call.remote && call.peerCamera && !call.peerHeld && !call.held;
  const visible = controls || !showRemote;
  const run = (action: Promise<string | null>) => { void action.then(problem => { if (problem) notify(problem); }); };
  const ringing = other?.phase === "incoming";
  const status = describe(call, now);

  // The own picture can be dragged to where it does not cover a face.
  const place = useRef(new Animated.ValueXY()).current;
  const drag = useRef(PanResponder.create({
    onMoveShouldSetPanResponder: (_, move) => Math.abs(move.dx) + Math.abs(move.dy) > 6,
    onPanResponderGrant: () => place.extractOffset(),
    onPanResponderMove: Animated.event([null, { dx: place.x, dy: place.y }], { useNativeDriver: false }),
    onPanResponderRelease: () => place.flattenOffset(),
  })).current;

  const more: Action[] = [
    { icon: "phone-portrait-outline", title: call.sharing ? "إيقاف مشاركة الشاشة" : "مشاركة الشاشة", onPress: () => run(engine.toggleShare()) },
    ...(call.camera ? [{ icon: "camera-reverse-outline" as const, title: "تبديل الكاميرا", onPress: () => engine.flipCamera() }] : []),
    ...(other && !ringing ? [{ icon: "swap-horizontal" as const, title: `التبديل إلى ${other.peer.name}`, onPress: () => { void engine.swap(); } }] : []),
  ];

  return (
    <View style={styles.page}>
      {showRemote && <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <RTCView streamURL={(call.remote as any).toURL()} style={{ flex: 1 }} objectFit={call.peerSharing ? "contain" : "cover"} zOrder={0} />
      </View>}
      <Pressable accessibilityLabel="إظهار أزرار المكالمة أو إخفاؤها" style={StyleSheet.absoluteFill} onPress={() => setControls(value => !value)} />
      {!showRemote && <View style={styles.center} pointerEvents="none">
        <Avatar name={call.peer.name} path={call.peer.avatarUrl} token={token} size={150} />
        {call.peerMuted && call.phase === "active" && <T style={styles.hint}>الميكروفون مكتوم عند الطرف الآخر</T>}
        {call.sharing && <T style={{ color: colors.accent }}>أنت تشارك شاشتك</T>}
        {call.phase === "connecting" && <ActivityIndicator color={colors.accent} />}
      </View>}
      {visible && <View style={styles.top} pointerEvents="box-none">
        {call.phase !== "ended" && call.phase !== "incoming" ? <Round icon="contract" label="تصغير المكالمة" onPress={onMinimize} /> : <View style={{ width: 48 }} />}
        <View style={{ flex: 1, alignItems: "center" }} pointerEvents="none">
          <T numberOfLines={1} style={styles.name}>{call.peer.name}</T>
          {!showRemote && !!call.peer.username && <T style={styles.shadow}>{handle(call.peer.username)}</T>}
          <T accessibilityLiveRegion="polite" style={styles.status}>{status}{showRemote && call.peerMuted ? " · مكتوم" : ""}{call.peerSharing ? " · يشارك شاشته" : ""}</T>
        </View>
        <View style={{ width: 48 }} />
      </View>}
      {other && !ringing && <Pressable accessibilityRole="button" accessibilityLabel={`التبديل إلى ${other.peer.name}`} onPress={() => { void engine.swap(); }} style={styles.held}><Ionicons name="pause" size={16} color={colors.accent} /><T numberOfLines={1} style={{ flex: 1 }}>{other.peer.name} · معلّقة</T><T style={{ color: colors.accent, fontFamily: fonts.bold }}>تبديل</T></Pressable>}
      {call.camera && call.local && <Animated.View {...drag.panHandlers} style={[styles.preview, { width: width * 0.32, height: Math.min(width * 0.52, height * 0.3), transform: place.getTranslateTransform() }]}>
        <RTCView streamURL={(call.local as any).toURL()} style={{ flex: 1 }} objectFit="cover" mirror zOrder={1} />
        <Pressable accessibilityRole="button" accessibilityLabel="تبديل الكاميرا" onPress={() => engine.flipCamera()} style={styles.flip}><Ionicons name="camera-reverse" size={19} color="#fff" /></Pressable>
      </Animated.View>}
      {call.phase === "incoming" ? (
        <View style={styles.incoming}>
          <Round icon={call.video ? "videocam" : "call"} label="رد" color="#1fbf6b" title="رد" onPress={() => { void engine.accept(); }} large />
          <Round icon="call" label="رفض" color={colors.danger} title="رفض" rotate onPress={() => engine.hangUp()} large />
        </View>
      ) : call.phase !== "ended" && visible ? (
        <View style={styles.bar}>
          <Round icon="ellipsis-horizontal" label="خيارات أخرى" plain disabled={call.phase !== "active" || call.busyMedia} onPress={() => setMenu(true)} />
          <Round icon={call.speaker ? "volume-high" : "volume-medium"} label="مكبّر الصوت" plain active={call.speaker} onPress={() => engine.toggleSpeaker()} />
          <Round icon={call.camera ? "videocam" : "videocam-off"} label="الكاميرا" plain active={call.camera} disabled={call.busyMedia || call.phase === "outgoing"} onPress={() => run(engine.toggleCamera())} />
          <Round icon={call.muted ? "mic-off" : "mic"} label={call.muted ? "إلغاء الكتم" : "كتم"} plain active={call.muted} onPress={() => engine.toggleMute()} />
          <Round icon="call" label="إنهاء" color={colors.danger} rotate onPress={() => engine.hangUp()} />
        </View>
      ) : null}
      {ringing && <IncomingBanner second call={other!} token={token} onDecline={() => engine.declineSecond()} onAnswer={() => setAnswering(true)} />}
      {ringing && answering && <Sheet title={`الرد على ${other!.peer.name}`} text={`أنت في مكالمة مع ${call.peer.name}`} onClose={() => setAnswering(false)} actions={[
        ...(call.phase === "active" ? [{ icon: "pause" as const, title: "تعليق الحالية والرد", onPress: () => { void engine.answerSecond(true); } }] : []),
        { icon: "call", title: "إنهاء الحالية والرد", onPress: () => { void engine.answerSecond(false); } },
      ]} />}
      {menu && <Sheet actions={more} onClose={() => setMenu(false)} />}
    </View>
  );
}

function Round({ icon, label, title, onPress, active, color, rotate, large, disabled, plain }: {
  icon: IconName; label: string; title?: string; onPress: () => void; active?: boolean; color?: string; rotate?: boolean; large?: boolean; disabled?: boolean; plain?: boolean;
}) {
  const size = large ? 70 : plain || color ? 52 : 48;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: active, disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => ({ alignItems: "center", gap: 6, opacity: disabled ? 0.35 : pressed ? 0.7 : 1 })}>
      <View style={{ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center", backgroundColor: color ?? (active ? "#fff" : plain ? "transparent" : "rgba(12,18,21,0.85)") }}>
        <Ionicons name={icon} size={large ? 31 : 25} color={active ? "#0a0f12" : "#fff"} style={rotate && { transform: [{ rotate: "135deg" }] }} />
      </View>
      {!!title && <T style={{ fontSize: 13 }}>{title}</T>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.background, zIndex: 50, elevation: 50 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, paddingBottom: 60 },
  top: { position: "absolute", top: 0, start: 0, end: 0, flexDirection: "row", alignItems: "flex-start", padding: 14 },
  name: { fontFamily: fonts.bold, fontSize: 21, lineHeight: 34, textShadowColor: "rgba(0,0,0,0.7)", textShadowRadius: 6 },
  shadow: { color: colors.muted, textShadowColor: "rgba(0,0,0,0.7)", textShadowRadius: 6 },
  status: { fontSize: 15, textAlign: "center", textShadowColor: "rgba(0,0,0,0.7)", textShadowRadius: 6 },
  hint: { fontSize: 12, color: colors.muted },
  held: { position: "absolute", top: 104, start: 16, end: 16, flexDirection: "row", alignItems: "center", gap: 10, padding: 12, borderRadius: 14, backgroundColor: "rgba(12,18,21,0.92)" },
  preview: { position: "absolute", top: 84, end: 14, borderRadius: 18, overflow: "hidden", backgroundColor: colors.raised },
  flip: { position: "absolute", top: 8, end: 8, width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(12,18,21,0.85)" },
  bar: { position: "absolute", bottom: 26, start: 16, end: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 10, borderRadius: 40, backgroundColor: "rgba(12,18,21,0.94)" },
  incoming: { position: "absolute", bottom: 50, start: 0, end: 0, flexDirection: "row", justifyContent: "space-evenly" },
  banner: { position: "absolute", top: 8, start: 8, end: 8, zIndex: 60, elevation: 60, gap: 12, padding: 14, borderRadius: 22, backgroundColor: "#1a262c" },
  pill: { flex: 1, height: 44, borderRadius: 22, flexDirection: "row", gap: 8, alignItems: "center", justifyContent: "center" },
  strip: { flexDirection: "row", alignItems: "center", gap: 10, height: 36, paddingHorizontal: 16, backgroundColor: colors.accent },
});
