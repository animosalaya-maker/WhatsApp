import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Image, Linking, Modal, Pressable, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Sharing from "expo-sharing";
import { api, errorMessage } from "../api";
import { Header, IconButton, mediaSource, T } from "../components/ui";
import { dayLabel, clock, fileSize } from "../format";
import { download, saveImage } from "../phone";
import { colors, fonts, shared } from "../theme";
import { Attachment, ATTACHMENT_BODY, attachmentsOf, Message } from "../types";

type Common = { conversationId: string; token: string; notify: (message: string) => void };
export type LibraryKind = "media" | "docs" | "links";
const TITLES: Record<LibraryKind, string> = { media: "الوسائط", docs: "المستندات", links: "الروابط" };
const linksIn = (text: string) => text.match(/https?:\/\/[^\s<>"]+/gi) ?? [];

/** A picture on the whole screen, with saving unless the chat is restricted. */
export function ImageViewer({ conversationId, file, token, notify, restricted, onClose }: Common & { file: Attachment; restricted?: boolean; onClose: () => void }) {
  return (
    <Modal visible animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: "#000" }}>
        <Image source={mediaSource(`/conversations/${conversationId}/attachments/${file.id}`, token)} resizeMode="contain" style={{ flex: 1 }} />
        <View style={styles.viewer}>
          <IconButton name="close" label="إغلاق" onPress={onClose} />
          {!restricted && <IconButton name="download-outline" label="حفظ في الهاتف" onPress={() => { void saveImage(conversationId, file, token).then(() => notify("حُفظت الصورة في هاتفك.")).catch(e => notify(errorMessage(e, "تعذّر حفظ الصورة."))); }} />}
        </View>
      </View>
    </Modal>
  );
}

export function LibraryScreen({ conversationId, token, notify, restricted, onBack }: Common & { restricted: boolean; onBack: () => void }) {
  const [kind, setKind] = useState<LibraryKind>("media");
  const [items, setItems] = useState<Message[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [image, setImage] = useState<Attachment | null>(null);
  const loading = useRef(false);
  const load = useCallback(async (before?: string) => {
    if (loading.current && before) return;
    loading.current = true;
    try {
      const page = await api<{ items: Message[]; hasMore: boolean }>(`/conversations/${conversationId}/library?kind=${kind}${before ? `&before=${encodeURIComponent(before)}` : ""}`, token);
      setItems(current => (before && current ? [...current, ...page.items] : page.items)); setHasMore(page.hasMore);
    } catch (e) { notify(errorMessage(e, "تعذّر التحميل")); setItems(current => current ?? []); }
    finally { loading.current = false; }
  }, [conversationId, kind, token, notify]);
  useEffect(() => { setItems(null); void load(); }, [load]);
  const more = () => { if (hasMore && items?.length) void load(items[items.length - 1].createdAt); };
  const openFile = async (file: Attachment) => {
    if (restricted) return notify("هذه دردشة مقيّدة. لا يمكن إخراج الملفات منها.");
    try { await Sharing.shareAsync(await download(conversationId, file, token), { mimeType: file.mimeType, dialogTitle: file.originalName }); } catch { notify("تعذّر فتح الملف."); }
  };
  return (
    <View style={{ flex: 1 }}>
      <Header title="الوسائط والروابط والمستندات" onBack={onBack} />
      <View style={styles.tabs}>{(Object.keys(TITLES) as LibraryKind[]).map(key => <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: kind === key }} onPress={() => setKind(key)} style={[styles.tab, kind === key && { borderBottomColor: colors.accent }]}><T style={{ color: kind === key ? colors.accent : colors.muted, fontFamily: fonts.medium }}>{TITLES[key]}</T></Pressable>)}</View>
      {!items ? <ActivityIndicator color={colors.accent} style={{ flex: 1 }} /> : (
        <FlatList key={kind} numColumns={kind === "media" ? 3 : 1} data={items} keyExtractor={item => item.id} contentContainerStyle={{ flexGrow: 1, padding: kind === "media" ? 2 : 0 }} onEndReached={more} onEndReachedThreshold={0.5}
          ListEmptyComponent={<View style={styles.empty}><T style={{ color: colors.muted }}>لا يوجد شيء هنا بعد.</T></View>}
          renderItem={({ item }) => {
            const file = attachmentsOf(item)[0];
            if (kind === "media") return file ? <Pressable accessibilityRole="imagebutton" accessibilityLabel="فتح الصورة" onPress={() => setImage(file)} style={{ width: "33.33%", aspectRatio: 1, padding: 2 }}><Image source={mediaSource(`/conversations/${conversationId}/attachments/${file.id}`, token)} style={{ flex: 1, backgroundColor: colors.raised }} /></Pressable> : null;
            if (kind === "docs") return file ? <Pressable accessibilityRole="button" onPress={() => { void openFile(file); }} style={styles.row}><Ionicons name="document-text" size={26} color={colors.accent} /><View style={{ flex: 1 }}><T numberOfLines={1} style={{ fontFamily: fonts.medium }}>{file.originalName}</T><T style={styles.meta}>{fileSize(file.size)} · {dayLabel(item.createdAt)}</T></View></Pressable> : null;
            return <View>{linksIn(item.body).map(url => <Pressable key={url} accessibilityRole="link" onPress={() => { void Linking.openURL(url).catch(() => notify("تعذّر فتح الرابط.")); }} style={styles.row}><Ionicons name="link" size={22} color={colors.accent} /><View style={{ flex: 1 }}><T numberOfLines={2} style={{ color: colors.accent }}>{`\u2066${url}\u2069`}</T><T style={styles.meta}>{dayLabel(item.createdAt)}</T></View></Pressable>)}</View>;
          }} />
      )}
      {image && <ImageViewer conversationId={conversationId} file={image} token={token} notify={notify} restricted={restricted} onClose={() => setImage(null)} />}
    </View>
  );
}

/** Search in a chat, or its saved messages when `saved` is set. */
export function MessagesScreen({ conversationId, token, notify, saved, meId, name, onBack }: Common & { saved?: boolean; meId: string; name: string; onBack: () => void }) {
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Message[] | null>(null);
  const [image, setImage] = useState<Attachment | null>(null);
  useEffect(() => {
    if (!saved && query.trim().length < 2) { setItems(null); return; }
    let cancelled = false;
    const timer = setTimeout(() => {
      api<{ items: Message[] }>(`/conversations/${conversationId}/${saved ? "starred" : `search?q=${encodeURIComponent(query.trim())}`}`, token)
        .then(page => { if (!cancelled) setItems(page.items); }).catch(e => { if (!cancelled) notify(errorMessage(e, "تعذّر التحميل")); });
    }, saved ? 0 : 350);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [saved, query, conversationId, token, notify]);
  return (
    <View style={{ flex: 1 }}>
      <Header title={saved ? "الرسائل المحفوظة" : "بحث في الدردشة"} onBack={onBack} />
      {!saved && <TextInput autoFocus accessibilityLabel="كلمة البحث" value={query} onChangeText={setQuery} maxLength={100} placeholder="ابحث في الرسائل" placeholderTextColor={colors.muted} style={[shared.input, { marginHorizontal: 16, marginBottom: 8 }]} />}
      <FlatList data={items ?? []} keyExtractor={item => item.id} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}
        ListEmptyComponent={<View style={styles.empty}><T style={{ color: colors.muted, textAlign: "center" }}>{items ? (saved ? "اضغط مطوّلاً على أي رسالة واختر «حفظ» لتظهر هنا." : "لا توجد نتائج.") : saved ? "جارٍ التحميل…" : "اكتب حرفين على الأقل."}</T></View>}
        renderItem={({ item }) => {
          const file = attachmentsOf(item)[0];
          return (
            <View style={styles.message}>
              <T style={styles.meta}>{item.senderId === meId ? "أنت" : name} · {dayLabel(item.createdAt)} {clock(item.createdAt)}</T>
              {file?.mimeType.startsWith("image/") ? <Pressable accessibilityRole="imagebutton" accessibilityLabel="فتح الصورة" onPress={() => setImage(file)}><Image source={mediaSource(`/conversations/${conversationId}/attachments/${file.id}`, token)} style={{ width: 130, height: 130, borderRadius: 12, backgroundColor: colors.raised }} /></Pressable>
                : <T selectable style={{ fontSize: 15 }}>{item.body === ATTACHMENT_BODY ? (file?.mimeType.startsWith("audio/") ? "🎤 رسالة صوتية" : `📄 ${file?.originalName ?? "ملف"}`) : item.body}</T>}
            </View>
          );
        }} />
      {image && <ImageViewer conversationId={conversationId} file={image} token={token} notify={notify} onClose={() => setImage(null)} />}
    </View>
  );
}

const styles = StyleSheet.create({
  viewer: { position: "absolute", top: 40, start: 10, end: 10, flexDirection: "row", justifyContent: "space-between" },
  tabs: { flexDirection: "row", borderBottomWidth: 1, borderColor: colors.line },
  tab: { flex: 1, alignItems: "center", paddingVertical: 12, borderBottomWidth: 2, borderBottomColor: "transparent" },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 18, paddingVertical: 12 },
  meta: { fontSize: 12, color: colors.muted },
  message: { gap: 4, paddingHorizontal: 18, paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.line },
  empty: { flex: 1, alignItems: "center", justifyContent: "center", padding: 34 },
});
