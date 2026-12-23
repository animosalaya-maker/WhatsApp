import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { LinearGradient } from "expo-linear-gradient";
import { api, errorMessage } from "../api";
import { reportUser } from "../report";
import { Avatar, Button, Header, IconName, mediaSource, T } from "../components/ui";
import { lastSeen, timeAgo } from "../format";
import { colors, fonts, shared } from "../theme";
import { handle, Person } from "../types";
import { PersonReels, Viewing } from "./Reels";
import { StatusViewer } from "./Status";

export function ContactScreen({ waslId, token, notify, onBack, onMessage, onCall, onBlocked, reelVersion, onReel }: {
  waslId: string; token: string; notify: (message: string) => void; onBack: () => void; onMessage: () => void; onCall: (video: boolean) => void; onBlocked: () => void;
  reelVersion: number; onReel: (viewing: Viewing) => void;
}) {
  const [person, setPerson] = useState<Person | null>(null);
  const [failed, setFailed] = useState(false);
  const [viewing, setViewing] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try { setPerson(await api<Person>(`/people/${waslId}`, token)); } catch (e) { setFailed(true); notify(errorMessage(e, "تعذّر فتح الملف الشخصي")); }
  }, [waslId, token, notify]);
  useEffect(() => { void load(); }, [load]);

  if (!person) return <View style={{ flex: 1 }}><Header title="الملف الشخصي" onBack={onBack} /><View style={styles.loading}>{failed ? <Button title="إعادة المحاولة" outline onPress={() => { void load(); }} /> : <ActivityIndicator color={colors.accent} />}</View></View>;

  const name = person.displayName || (person.username ? `@${person.username}` : "مستخدم وصل");
  const status = person.statuses[person.statuses.length - 1];
  const cover = status?.imageUrl ?? person.coverUrl;
  const presence = person.online ? "متصل الآن" : lastSeen(person.lastSeenAt);
  const toggleBlock = () => {
    const apply = async () => {
      try {
        if (person.blockedByMe) { await api(`/safety/blocks/${waslId}`, token, { method: "DELETE" }); await load(); }
        else { await api("/safety/blocks", token, { method: "POST", body: JSON.stringify({ targetWaslId: waslId }) }); onBlocked(); }
      } catch (e) { notify(errorMessage(e, "تعذّر تنفيذ الطلب")); }
    };
    if (person.blockedByMe) void apply();
    else Alert.alert(`حظر ${name}؟`, "لن تتمكنا من المراسلة أو الاتصال ببعضكما.", [{ text: "إلغاء", style: "cancel" }, { text: "حظر", style: "destructive", onPress: () => { void apply(); } }]);
  };
  const open = (url: string) => { void Linking.openURL(url).catch(() => notify("تعذّر فتح الرابط.")); };

  return (
    <View style={{ flex: 1 }}>
      <Header title="الملف الشخصي" onBack={onBack} />
      <ScrollView contentContainerStyle={{ paddingBottom: 36 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={status ? "مشاهدة الحالة" : "الغلاف"} disabled={!status} onPress={() => setViewing(true)}>
          {cover?.startsWith("/media/") ? <Image source={mediaSource(cover, token)} style={styles.cover} /> : <LinearGradient colors={["#0b5450", "#072a30", colors.background]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cover} />}
          {status && <View style={styles.status}>
            {!!status.body && <T numberOfLines={2} style={styles.statusText}>{status.body}</T>}
            <View style={[shared.row, { gap: 6 }]}><Ionicons name="aperture" size={15} color={colors.accent} /><T style={{ fontSize: 12 }}>آخر حالة · {timeAgo(status.createdAt)}</T></View>
          </View>}
        </Pressable>
        <View style={styles.identity}>
          <Pressable accessibilityRole="button" accessibilityLabel={status ? "مشاهدة الحالة" : name} disabled={!status} onPress={() => setViewing(true)} style={[styles.ring, !status && { borderColor: colors.line }]}><Avatar name={name} path={person.avatarUrl} token={token} size={104} /></Pressable>
          <T style={styles.name}>{name}</T>
          {!!person.username && <T selectable style={{ color: colors.accent, fontSize: 15 }}>{handle(person.username)}</T>}
          {!!presence && <T style={{ color: person.online ? colors.accent : colors.muted, fontSize: 13 }}>{presence}</T>}
        </View>
        {!person.blockedByMe && <View style={styles.actions}>
          <Action icon="chatbubble-ellipses" label="رسالة" onPress={onMessage} />
          <Action icon="call" label="اتصال" onPress={() => onCall(false)} />
          <Action icon="videocam" label="فيديو" onPress={() => onCall(true)} />
        </View>}
        {!person.blockedByMe && <View style={{ paddingBottom: 16 }}><PersonReels waslId={waslId} token={token} version={reelVersion} notify={notify} onOpen={onReel} /></View>}
        <View style={{ paddingHorizontal: 16, gap: 12 }}>
          {!!person.bio && <View style={[shared.card, styles.box]}><T style={styles.label}>النبذة</T><T>{person.bio}</T></View>}
          {!!person.links.length && <View style={[shared.card, styles.box]}><T style={styles.label}>الروابط</T>
            {person.links.map(url => <Pressable key={url} accessibilityRole="link" onPress={() => open(url)} style={styles.link}><Ionicons name="link" size={18} color={colors.accent} /><T numberOfLines={1} style={{ flex: 1, color: colors.accent }}>{`\u2066${url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}\u2069`}</T></Pressable>)}
          </View>}
          {!!person.phone && <View style={[shared.card, styles.box]}><T style={styles.label}>رقم الهاتف</T>
            <Pressable accessibilityRole="button" onPress={() => open(`tel:${person.phone}`)} onLongPress={() => { void Clipboard.setStringAsync(person.phone!).then(() => notify("تم نسخ الرقم.")); }} style={styles.link}><Ionicons name="phone-portrait-outline" size={18} color={colors.accent} /><T style={{ flex: 1, fontFamily: fonts.medium }}>{`\u2066${person.phone}\u2069`}</T></Pressable>
          </View>}
          <Button title={person.blockedByMe ? "إلغاء الحظر" : "حظر"} outline danger={!person.blockedByMe} icon="ban-outline" onPress={toggleBlock} />
          <Button title="إبلاغ" outline danger icon="flag-outline" onPress={() => reportUser(waslId, token, notify)} />
        </View>
      </ScrollView>
      {viewing && <StatusViewer name={name} avatarUrl={person.avatarUrl} statuses={person.statuses} token={token} onClose={() => setViewing(false)} />}
    </View>
  );
}

function Action({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [shared.card, styles.action, pressed && { opacity: 0.6 }]}><Ionicons name={icon} size={22} color={colors.accent} /><T style={{ fontSize: 12 }}>{label}</T></Pressable>;
}

const styles = StyleSheet.create({
  loading: { flex: 1, justifyContent: "center", padding: 24 },
  cover: { width: "100%", height: 210, backgroundColor: colors.raised },
  status: { position: "absolute", top: 0, start: 0, end: 0, padding: 14, gap: 4, backgroundColor: "rgba(3,7,9,0.5)" },
  statusText: { fontFamily: fonts.medium, fontSize: 16 },
  identity: { alignItems: "center", marginTop: -58, paddingHorizontal: 24 },
  ring: { borderRadius: 60, borderWidth: 3, borderColor: colors.accent, padding: 2, backgroundColor: colors.background },
  name: { fontFamily: fonts.bold, fontSize: 22, marginTop: 6 },
  actions: { flexDirection: "row", gap: 10, padding: 16 },
  action: { flex: 1, alignItems: "center", paddingVertical: 10, gap: 3 },
  box: { padding: 14, gap: 4 },
  label: { color: colors.muted, fontSize: 12 },
  link: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 6 },
});
