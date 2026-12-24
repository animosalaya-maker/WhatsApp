import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, BackHandler, Image, Linking, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { api, errorMessage } from "../api";
import { Slide } from "../components/Motion";
import { Divider, Row, ToggleRow } from "../components/Row";
import { Sheet, useSheet } from "../components/Sheet";
import { Avatar, Button, Header, IconButton, IconName, mediaSource, T, Verified } from "../components/ui";
import { calendarDate, clock, lastSeen } from "../format";
import { reportUser } from "../report";
import { getPrefs, recentMessages, setPrefs, usePrefs } from "../store";
import { colors, fonts, shared } from "../theme";
import { Attachment, attachmentsOf, ChatDetails, ChatPreferences, handle, Person } from "../types";
import { ImageViewer, LibraryScreen, MessagesScreen } from "./Library";
import { LinkIcons } from "./Profile";
import { PersonReels, Viewing } from "./Reels";
import { StatusViewer } from "./Status";

export const MUTE: [number, string][] = [[28_800, "8 ساعات"], [604_800, "أسبوع"], [-1, "دائماً"], [0, "تشغيل الإشعارات"]];
const DISAPPEAR: [number, string][] = [[86_400, "24 ساعة"], [604_800, "7 أيام"], [7_776_000, "90 يوماً"], [0, "إيقاف"]];
export const disappearText = (seconds?: number | null) => DISAPPEAR.find(([value]) => value === (seconds ?? 0))![1];
export const isMuted = (until?: string | null) => !!until && new Date(until).getTime() > Date.now();
type Page = "search" | "library" | "saved" | "reels";

export function ContactScreen({ waslId, conversationId, meId, token, notify, onBack, onCall, onBlocked, onChanged, onCleared, allLists, reelVersion, onReel }: {
  waslId: string; conversationId: string; meId: string; token: string; notify: (message: string) => void; onBack: () => void; onCall: (video: boolean) => void; onBlocked: () => void;
  onChanged: () => void; onCleared: () => void; allLists: string[]; reelVersion: number; onReel: (viewing: Viewing) => void;
}) {
  const [person, setPerson] = useState<Person | null>(null);
  const [details, setDetails] = useState<ChatDetails | null>(null);
  const [failed, setFailed] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [page, setPage] = useState<Page | null>(null);
  const [image, setImage] = useState<Attachment | null>(null);
  const [lists, setLists] = useState(false);
  const sheet = useSheet();
  const { translate } = usePrefs();
  const chat = `/conversations/${conversationId}`;
  const load = useCallback(async () => {
    setFailed(false);
    try {
      const found = await api<Person>(`/people/${waslId}`, token);
      setPerson(found);
      if (!found.blockedByMe) setDetails(await api<ChatDetails>(`${chat}/details`, token));
    } catch (e) { setFailed(true); notify(errorMessage(e, "تعذّر فتح الملف الشخصي")); }
  }, [waslId, chat, token, notify]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!page) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => { setPage(null); return true; });
    return () => subscription.remove();
  }, [page]);

  if (!person || (!details && !person.blockedByMe)) return <View style={{ flex: 1 }}><Header title="" onBack={onBack} /><View style={styles.loading}>{failed ? <Button title="إعادة المحاولة" outline onPress={() => { void load(); }} /> : <ActivityIndicator color={colors.accent} />}</View></View>;

  const name = person.displayName || (person.username ? `@${person.username}` : "مستخدم وصل");
  const status = person.statuses[person.statuses.length - 1];
  const presence = person.online ? "متصل الآن" : lastSeen(person.lastSeenAt);
  const send = async (path: "preferences" | "rules", body: object) => {
    try { const result = await api<Partial<ChatDetails>>(`${chat}/${path}`, token, { method: "PATCH", body: JSON.stringify(body) }); setDetails(current => current && { ...current, ...result }); onChanged(); }
    catch (e) { notify(errorMessage(e, "تعذّر حفظ التغيير")); }
  };
  const prefer = (body: ChatPreferences) => { void send("preferences", body); };
  const confirm = (title: string, text: string, action: string, run: () => Promise<void>) => Alert.alert(title, text, [{ text: "إلغاء", style: "cancel" }, { text: action, style: "destructive", onPress: () => { void run().catch(e => notify(errorMessage(e, "تعذّر تنفيذ الطلب"))); } }]);
  const toggleBlock = () => person.blockedByMe
    ? void api(`/safety/blocks/${waslId}`, token, { method: "DELETE" }).then(load).catch(e => notify(errorMessage(e, "تعذّر تنفيذ الطلب")))
    : confirm(`حظر ${name}؟`, "لن تتمكنا من المراسلة أو الاتصال ببعضكما.", "حظر", async () => { await api("/safety/blocks", token, { method: "POST", body: JSON.stringify({ targetWaslId: waslId }) }); onBlocked(); });
  const clear = () => confirm("مسح محتوى الدردشة؟", "تُمسح عندك فقط، وتبقى عند الطرف الآخر.", "مسح", async () => { await api(`${chat}/clear`, token, { method: "POST" }); recentMessages.delete(conversationId); await load(); onCleared(); });
  const media = details?.recent.flatMap(item => attachmentsOf(item)) ?? [];
  const total = details ? details.counts.media + details.counts.docs + details.counts.links : 0;
  const translated = translate.includes(conversationId);

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.header}>
        <IconButton name="arrow-forward" label="رجوع" onPress={onBack} />
        <View style={{ flex: 1 }} />
        <IconButton name="ellipsis-vertical" label="خيارات" onPress={() => sheet.open({ title: name, actions: [
          { icon: "copy-outline", title: "نسخ المعرّف", onPress: () => { void Clipboard.setStringAsync(handle(person.username ?? waslId)).then(() => notify("تم نسخ المعرّف.")); } },
          { icon: "film-outline", title: "مقاطع الريلز", onPress: () => setPage("reels") },
        ] })} />
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: 36 }}>
        {person.coverUrl?.startsWith("/media/") && <Image source={mediaSource(person.coverUrl, token)} style={{ position: "absolute", top: 0, start: 0, end: 0, height: 92, opacity: 0.55, backgroundColor: colors.raised }} />}
        <View style={[styles.identity, !!person.coverUrl && { paddingTop: 26 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel={status ? "مشاهدة الحالة" : name} disabled={!status} onPress={() => setViewing(true)} style={[styles.ring, !status && { borderColor: "transparent" }]}><Avatar name={name} path={person.avatarUrl} token={token} size={118} /></Pressable>
          <View style={[shared.row, { gap: 6 }]}><T style={styles.name}>{name}</T>{person.verified && <Verified size={21} />}</View>
          {!!person.username && <T selectable style={{ color: colors.muted, fontSize: 16 }}>{handle(person.username)}</T>}
          {!!presence && <T style={{ color: person.online ? colors.accent : colors.muted, fontSize: 13 }}>{presence}</T>}
          {!!person.bio && <T style={{ textAlign: "center", marginTop: 4 }}>{person.bio}</T>}
          <LinkIcons links={person.links} notify={notify} />
        </View>
        {details && <>
          <View style={styles.actions}>
            <Round icon="call-outline" label="مكالمة صوتية" onPress={() => onCall(false)} />
            <Round icon="videocam-outline" label="فيديو" onPress={() => onCall(true)} />
            <Round icon="search" label="بحث" onPress={() => setPage("search")} />
          </View>
          {!!person.phone && <Row icon="call-outline" title={`\u2066${person.phone}\u2069`} onPress={() => { void Linking.openURL(`tel:${person.phone}`).catch(() => notify("تعذّر فتح الهاتف.")); }} />}
          <Pressable accessibilityRole="button" onPress={() => setPage("library")} style={styles.library}><T style={{ flex: 1, color: colors.muted }}>وسائط وروابط ومستندات</T><T style={{ color: colors.muted }}>{total}</T><Ionicons name="chevron-back" size={16} color={colors.muted} /></Pressable>
          {!!media.length && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 16, paddingBottom: 12 }}>{media.map(file => <Pressable key={file.id} accessibilityRole="imagebutton" accessibilityLabel="فتح الصورة" onPress={() => setImage(file)}><Image source={mediaSource(`${chat}/attachments/${file.id}`, token)} style={styles.thumb} /></Pressable>)}</ScrollView>}
          <Divider />
          <Row icon={isMuted(details.mutedUntil) ? "notifications-off-outline" : "notifications-outline"} title="الإشعارات" text={isMuted(details.mutedUntil) ? (new Date(details.mutedUntil!).getFullYear() > 9000 ? "مكتومة دائماً" : `مكتومة حتى ${calendarDate(details.mutedUntil!)} ${clock(details.mutedUntil!)}`) : undefined}
            onPress={() => sheet.open({ title: "كتم الإشعارات", actions: MUTE.map(([muteSeconds, title]) => ({ title, onPress: () => prefer({ muteSeconds }) })) })} />
          <ToggleRow icon="image-outline" title="حفظ الوسائط في الهاتف" text="تُحفظ الصور الجديدة من هذه الدردشة تلقائياً" value={details.saveMedia} onChange={saveMedia => prefer({ saveMedia })} />
          <Row icon="bookmark-outline" title="الرسائل المحفوظة" text={details.starred ? String(details.starred) : undefined} onPress={() => setPage("saved")} />
          <Row icon="lock-closed-outline" title="التشفير" text="المكالمات بينكما مشفّرة من هاتف إلى هاتف. الرسائل مشفّرة أثناء الإرسال ومحفوظة على خادم وصل." />
          <Row icon="timer-outline" title="الرسائل ذاتية الاختفاء" text={disappearText(details.disappearSeconds)} onPress={() => sheet.open({ title: "الرسائل ذاتية الاختفاء", text: "تُحذف الرسائل الجديدة عند الطرفين بعد المدة التي تختارها.", actions: DISAPPEAR.map(([disappearSeconds, title]) => ({ title, selected: (details.disappearSeconds ?? 0) === disappearSeconds, onPress: () => { void send("rules", { disappearSeconds }); } })) })} />
          <ToggleRow icon="shield-half-outline" title="دردشة مقيّدة" text="تمنع لقطات الشاشة والنسخ وحفظ الصور عند الطرفين" value={details.restricted} onChange={restricted => { void send("rules", { restricted }); }} />
          <ToggleRow icon="language-outline" title="ترجمة الرسائل" text="إلى العربية، على هاتفك" value={translated} onChange={on => setPrefs({ translate: on ? [...getPrefs().translate, conversationId] : getPrefs().translate.filter(id => id !== conversationId) })} />
          <Divider />
          <Row icon={details.favorite ? "heart-dislike-outline" : "heart-outline"} title={details.favorite ? "إزالة من المفضلة" : "إضافة إلى المفضلة"} onPress={() => prefer({ favorite: !details.favorite })} />
          <Row icon="list-outline" title="إضافة إلى القائمة" text={details.lists.join("، ") || undefined} onPress={() => setLists(true)} />
          <Row icon="trash-outline" title="مسح محتوى الدردشة" danger onPress={clear} />
        </>}
        <Row icon="ban-outline" title={person.blockedByMe ? `إلغاء حظر ${name}` : `حظر ${name}`} danger={!person.blockedByMe} onPress={toggleBlock} />
        <Row icon="thumbs-down-outline" title={`الإبلاغ عن ${name}`} danger onPress={() => reportUser(waslId, token, notify)} />
      </ScrollView>
      {page && <Slide key={page}>
        {page === "search" ? <MessagesScreen conversationId={conversationId} token={token} notify={notify} meId={meId} name={name} onBack={() => setPage(null)} />
          : page === "saved" ? <MessagesScreen saved conversationId={conversationId} token={token} notify={notify} meId={meId} name={name} onBack={() => setPage(null)} />
          : page === "library" ? <LibraryScreen conversationId={conversationId} token={token} notify={notify} restricted={!!details?.restricted} onBack={() => setPage(null)} />
          : <View style={{ flex: 1 }}><Header title={name} onBack={() => setPage(null)} /><ScrollView><PersonReels waslId={waslId} token={token} version={reelVersion} notify={notify} onOpen={onReel} /></ScrollView></View>}
      </Slide>}
      {sheet.node}
      {lists && details && <ListPicker all={allLists} chosen={details.lists} onClose={() => setLists(false)} onChange={value => prefer({ lists: value })} />}
      {image && <ImageViewer conversationId={conversationId} file={image} token={token} notify={notify} restricted={details?.restricted} onClose={() => setImage(null)} />}
      {viewing && <StatusViewer name={name} avatarUrl={person.avatarUrl} statuses={person.statuses} token={token} onClose={() => setViewing(false)} />}
    </View>
  );
}

/** Own groups of chats, such as "work" or "has not paid". */
function ListPicker({ all, chosen, onClose, onChange }: { all: string[]; chosen: string[]; onClose: () => void; onChange: (lists: string[]) => void }) {
  const [text, setText] = useState("");
  const names = [...new Set([...all, ...chosen])];
  const add = () => { const name = text.trim(); if (name && !chosen.includes(name)) onChange([...chosen, name]); setText(""); };
  return (
    <Sheet title="القوائم" text="تظهر كل قائمة كزر فوق دردشاتك." onClose={onClose}>
      {names.map(name => { const on = chosen.includes(name); return <Row key={name} title={name} onPress={() => onChange(on ? chosen.filter(item => item !== name) : [...chosen, name])}><Ionicons name={on ? "checkbox" : "square-outline"} size={23} color={colors.accent} /></Row>; })}
      <View style={{ flexDirection: "row", gap: 10, paddingHorizontal: 20, paddingTop: 10 }}>
        <TextInput accessibilityLabel="اسم القائمة" value={text} onChangeText={setText} maxLength={30} placeholder="قائمة جديدة" placeholderTextColor={colors.muted} onSubmitEditing={add} style={[shared.input, { flex: 1 }]} />
        <Button title="إضافة" disabled={!text.trim() || chosen.length >= 10} onPress={add} />
      </View>
    </Sheet>
  );
}

function Round({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => ({ alignItems: "center", gap: 6, width: 92, opacity: pressed ? 0.6 : 1 })}><View style={styles.round}><Ionicons name={icon} size={24} color={colors.text} /></View><T style={{ fontSize: 13 }}>{label}</T></Pressable>;
}

const styles = StyleSheet.create({
  loading: { flex: 1, justifyContent: "center", padding: 24 },
  header: { height: 54, flexDirection: "row", alignItems: "center", paddingHorizontal: 8 },
  identity: { alignItems: "center", paddingHorizontal: 24 },
  ring: { borderRadius: 66, borderWidth: 3, borderColor: colors.accent, padding: 3, marginBottom: 6 },
  name: { fontFamily: fonts.bold, fontSize: 24, lineHeight: 38 },
  actions: { flexDirection: "row", justifyContent: "center", gap: 10, paddingVertical: 18 },
  round: { width: 72, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center", backgroundColor: colors.raised },
  library: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 22, paddingVertical: 12 },
  thumb: { width: 92, height: 92, borderRadius: 10, backgroundColor: colors.raised },
});
