import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import { SafeAreaView } from "react-native-safe-area-context";
import { api, errorMessage } from "../api";
import { Avatar, Button, Fab, Header, IconButton, mediaSource, T } from "../components/ui";
import { Skeleton } from "../components/Motion";
import { timeAgo } from "../format";
import { colors, fonts, shared } from "../theme";
import { Me, StatusFeed, StatusPost } from "../types";

const SECONDS = 7;
type Viewing = { name: string; avatarUrl?: string | null; statuses: StatusPost[]; mine?: boolean };

export function StatusScreen({ me, token, active, notify }: { me: Me; token: string; active: boolean; notify: (message: string) => void }) {
  const [feed, setFeed] = useState<StatusFeed | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [composing, setComposing] = useState(false);
  const [viewing, setViewing] = useState<Viewing | null>(null);
  const load = useCallback(async () => {
    setFailed(false);
    try { setFeed(await api<StatusFeed>("/statuses", token)); } catch (e) { setFailed(true); notify(errorMessage(e, "تعذّر تحميل الحالات")); }
  }, [token, notify]);
  useEffect(() => { if (active) void load(); }, [load, active]);

  async function remove(post: StatusPost) {
    try { await api(`/statuses/${post.id}`, token, { method: "DELETE" }); setViewing(null); await load(); } catch (e) { notify(errorMessage(e, "تعذّر حذف الحالة")); }
  }
  const last = (items: StatusPost[]) => items[items.length - 1];

  return (
    <View style={{ flex: 1 }}>
      <Header title="التحديثات" />
      {!feed ? <View style={styles.center}>{failed ? <Button title="إعادة المحاولة" outline onPress={() => { void load(); }} /> : <Skeleton style={{ alignSelf: "stretch", flex: 1 }} />}</View> : (
        <ScrollView contentContainerStyle={{ paddingBottom: 30 }} refreshControl={<RefreshControl refreshing={refreshing} colors={[colors.accent]} tintColor={colors.accent} progressBackgroundColor={colors.raised} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
          <T style={styles.section}>الحالة</T>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 16 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="إضافة حالة" onPress={() => setComposing(true)} style={[styles.card, { alignItems: "center", backgroundColor: colors.surface }]}>
              <View style={{ marginTop: 22 }}><Avatar name={me.profile.displayName} path={me.profile.avatarUrl} token={token} size={62} /><View style={styles.plus}><Ionicons name="add" size={17} color={colors.onAccent} /></View></View>
              <T style={styles.cardName}>إضافة حالة</T>
            </Pressable>
            {!!feed.mine.length && <Card name="حالتي" avatarUrl={me.profile.avatarUrl} post={last(feed.mine)} token={token} onPress={() => setViewing({ name: "حالتي", avatarUrl: me.profile.avatarUrl, statuses: feed.mine, mine: true })} />}
            {feed.people.map(person => {
              const name = person.displayName || (person.username ? `@${person.username}` : "مستخدم");
              return <Card key={person.waslId} name={name} avatarUrl={person.avatarUrl} post={last(person.statuses)} token={token} onPress={() => setViewing({ name, avatarUrl: person.avatarUrl, statuses: person.statuses })} />;
            })}
          </ScrollView>
          {!feed.people.length && <T style={{ color: colors.muted, padding: 16 }}>لا توجد حالات من أصدقائك الآن.</T>}
        </ScrollView>
      )}
      <Fab icon="camera" label="إضافة حالة" onPress={() => setComposing(true)} />
      <Composer open={composing} token={token} onClose={() => setComposing(false)} onPosted={() => { setComposing(false); void load(); }} />
      {viewing && <StatusViewer {...viewing} token={token} onClose={() => setViewing(null)} onDelete={viewing.mine ? post => { void remove(post); } : undefined} />}
    </View>
  );
}

/** The newest picture or text of a person, with the person above it. */
function Card({ name, avatarUrl, post, token, onPress }: { name: string; avatarUrl?: string | null; post: StatusPost; token: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`حالة ${name}`} onPress={onPress} style={styles.card}>
      {post.imageUrl ? <Image source={mediaSource(post.imageUrl, token)} style={StyleSheet.absoluteFill} /> : <LinearGradient colors={["#0b5450", "#072a30"]} style={[StyleSheet.absoluteFill, { justifyContent: "center", padding: 8 }]}><T numberOfLines={3} style={{ textAlign: "center", fontSize: 12 }}>{post.body}</T></LinearGradient>}
      <View style={[styles.ring, { margin: 8, alignSelf: "flex-start" }]}><Avatar name={name} path={avatarUrl} token={token} size={38} /></View>
      <LinearGradient colors={["transparent", "rgba(0,0,0,0.8)"]} style={styles.shade} />
      <T numberOfLines={1} style={styles.cardName}>{name}</T>
    </Pressable>
  );
}

function Composer({ open, token, onClose, onPosted }: { open: boolean; token: string; onClose: () => void; onPosted: () => void }) {
  const [text, setText] = useState("");
  const [image, setImage] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const close = () => { if (busy) return; setText(""); setImage(null); setError(""); onClose(); };

  async function pick() {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.75 });
      if (!result.canceled) setImage(result.assets[0]);
    } catch (e) { setError(errorMessage(e, "تعذّر فتح الصور")); }
  }
  async function post() {
    setBusy(true); setError("");
    try {
      const form = new FormData();
      if (text.trim()) form.append("body", text.trim());
      if (image) form.append("file", { uri: image.uri, name: "status.jpg", type: image.mimeType || "image/jpeg" } as any);
      await api("/statuses", token, { method: "POST", body: form });
      setText(""); setImage(null); onPosted();
    } catch (e) { setError(errorMessage(e, "تعذّر نشر الحالة")); }
    finally { setBusy(false); }
  }

  return (
    <Modal visible={open} animationType="slide" onRequestClose={close}>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
          <Header title="حالة جديدة"><IconButton name="close" label="إغلاق" onPress={close} /></Header>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 12 }}>
            {image && <Image source={{ uri: image.uri }} resizeMode="contain" style={styles.chosen} />}
            <TextInput accessibilityLabel="نص الحالة" value={text} onChangeText={setText} multiline maxLength={500} placeholder={image ? "أضف تعليقاً…" : "بماذا تفكر؟"} placeholderTextColor={colors.muted} style={[shared.input, { minHeight: 110, textAlignVertical: "top" }]} />
            <Button title={image ? "تغيير الصورة" : "إضافة صورة"} outline icon="image-outline" onPress={() => { void pick(); }} />
            <T style={styles.meta}>تظهر لمن راسلتهم، وتختفي بعد 24 ساعة.</T>
            {!!error && <T style={{ color: colors.danger }}>{error}</T>}
            <Button title="نشر" busy={busy} disabled={!text.trim() && !image} onPress={() => { void post(); }} />
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

export function StatusViewer({ name, avatarUrl, statuses, token, onClose, onDelete }: Viewing & { token: string; onClose: () => void; onDelete?: (post: StatusPost) => void }) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const post = statuses[Math.min(index, statuses.length - 1)];
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const next = useCallback(() => setIndex(current => { if (current + 1 < statuses.length) return current + 1; setTimeout(() => closeRef.current(), 0); return current; }), [statuses.length]);
  useEffect(() => { if (paused) return; const timer = setTimeout(next, SECONDS * 1000); return () => clearTimeout(timer); }, [index, paused, next]);

  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: "#000" }}>
        {post.imageUrl ? <Image source={mediaSource(post.imageUrl, token)} resizeMode="contain" style={StyleSheet.absoluteFill} />
          : <LinearGradient colors={["#0b5450", "#072a30", "#030709"]} style={StyleSheet.absoluteFill} />}
        <View style={styles.touch}>
          <Pressable accessibilityLabel="السابق" style={{ flex: 1 }} onPressIn={() => setPaused(true)} onPressOut={() => setPaused(false)} onPress={() => setIndex(current => Math.max(0, current - 1))} />
          <Pressable accessibilityLabel="التالي" style={{ flex: 2 }} onPressIn={() => setPaused(true)} onPressOut={() => setPaused(false)} onPress={next} />
        </View>
        <View style={{ flexDirection: "row", gap: 4, padding: 8 }}>{statuses.map((item, i) => <View key={item.id} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: i <= index ? colors.accent : "rgba(255,255,255,0.3)" }} />)}</View>
        <View style={[shared.row, { paddingHorizontal: 8, gap: 10 }]}>
          <IconButton name="arrow-forward" label="رجوع" onPress={onClose} />
          <Avatar name={name} path={avatarUrl} token={token} size={40} />
          <View style={{ flex: 1 }}><T style={{ fontFamily: fonts.bold }}>{name}</T><T style={{ fontSize: 11 }}>{timeAgo(post.createdAt)}</T></View>
          {onDelete && <IconButton name="trash-outline" label="حذف الحالة" onPress={() => { setPaused(true); Alert.alert("حذف الحالة؟", undefined, [{ text: "إلغاء", style: "cancel", onPress: () => setPaused(false) }, { text: "حذف", style: "destructive", onPress: () => onDelete(post) }], { onDismiss: () => setPaused(false) }); }} />}
        </View>
        {!!post.body && (post.imageUrl ? <View style={styles.caption} pointerEvents="none"><T style={{ textAlign: "center", fontSize: 16 }}>{post.body}</T></View>
          : <View style={styles.center} pointerEvents="none"><T style={{ textAlign: "center", fontSize: 25, lineHeight: 42, fontFamily: fonts.medium }}>{post.body}</T></View>)}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  card: { width: 104, height: 172, borderRadius: 16, overflow: "hidden", borderWidth: 1, borderColor: colors.line, backgroundColor: colors.raised },
  cardName: { position: "absolute", bottom: 8, start: 8, end: 8, fontFamily: fonts.medium, fontSize: 13 },
  shade: { position: "absolute", bottom: 0, start: 0, end: 0, height: 60 },
  plus: { position: "absolute", bottom: -2, end: -2, width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.surface, alignItems: "center", justifyContent: "center", backgroundColor: colors.accent },
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 9 },
  ring: { padding: 2, borderRadius: 32, borderWidth: 2.5, borderColor: colors.accent },
  name: { fontFamily: fonts.bold, fontSize: 16 },
  meta: { fontSize: 12, color: colors.muted },
  section: { fontFamily: fonts.bold, color: colors.muted, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
  chosen: { height: 300, borderRadius: 16, backgroundColor: colors.surface },
  touch: { ...StyleSheet.absoluteFillObject, flexDirection: "row" },
  caption: { position: "absolute", bottom: 0, start: 0, end: 0, padding: 22, backgroundColor: "rgba(0,0,0,0.55)" },
});
