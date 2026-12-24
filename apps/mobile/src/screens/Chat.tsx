import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, FlatList, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Audio } from "expo-av";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import * as Sharing from "expo-sharing";
import { Socket } from "socket.io-client";
import { api, errorMessage } from "../api";
import { useSheet } from "../components/Sheet";
import { Avatar, IconButton, IconName, mediaSource, Name, T } from "../components/ui";
import { VoicePlayer } from "../components/Voice";
import { clock, dayKey, dayLabel, duration, fileSize, lastSeen } from "../format";
import { blockScreenshots, download, saveImage, toArabic } from "../phone";
import { clearMessages } from "../push";
import { MESSAGE_SIZE, recentMessages, rememberMessages, usePrefs } from "../store";
import { colors, fonts, shared } from "../theme";
import { Attachment, ATTACHMENT_BODY, attachmentsOf, Conversation, Me, Message, peerName } from "../types";
import { disappearText } from "./Contact";
import { ImageViewer } from "./Library";

const MIN_VOICE_MS = 700;
const MAX_VOICE_MS = 15 * 60_000 - 1000;
type LocalFile = { uri: string; name: string; type: string };

export function ChatScreen({ me, token, conversation, socket, ready, inCall, onBack, onProfile, onCall, onChanged, notify }: {
  me: Me; token: string; conversation: Conversation; socket: Socket | null; ready: boolean; inCall: boolean;
  onBack: () => void; onProfile: () => void; onCall: (video: boolean) => void; onChanged: () => void; notify: (message: string) => void;
}) {
  const id = conversation.id;
  // Newest first: the list is inverted, so it opens at the latest message.
  const [messages, setMessages] = useState<Message[]>(() => recentMessages.get(id)?.items ?? []);
  const [hasMore, setHasMore] = useState(() => recentMessages.get(id)?.hasMore ?? false);
  const [loading, setLoading] = useState(() => !recentMessages.has(id));
  const textSize = MESSAGE_SIZE[usePrefs().textSize];
  const { translate } = usePrefs();
  const translated = translate.includes(id);
  const restricted = !!conversation.restricted;
  const sheet = useSheet();
  const saveMedia = useRef(false);
  saveMedia.current = !!conversation.saveMedia && !restricted;
  const [failed, setFailed] = useState(false);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState<Message | null>(null);
  const [readAt, setReadAt] = useState(conversation.peerReadAt ?? null);
  const [typing, setTyping] = useState(false);
  const [presence, setPresence] = useState<{ online: boolean; lastSeenAt: string | null } | null>(null);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [image, setImage] = useState<Attachment | null>(null);
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [recordedMs, setRecordedMs] = useState(0);
  const recordingRef = useRef<Audio.Recording | null>(null);
  const startingRef = useRef(false);
  const alive = useRef(true);
  const loadingRef = useRef(false);
  const typingSent = useRef(0);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const add = useCallback((message: Message) => {
    setMessages(current => current.some(item => item.id === message.id) ? current
      : [message, ...current].sort((a, b) => (a.createdAt === b.createdAt ? 0 : a.createdAt < b.createdAt ? 1 : -1)));
  }, []);

  const loadLatest = useCallback(async () => {
    try {
      const result = await api<{ items: Message[]; hasMore: boolean }>(`/conversations/${id}/messages`, token);
      if (!alive.current) return;
      setMessages(result.items.reverse()); setHasMore(result.hasMore); setFailed(false);
    } catch (e) {
      if (alive.current) { setFailed(true); notify(errorMessage(e, "تعذّر تحميل الرسائل")); }
    } finally { if (alive.current) setLoading(false); }
  }, [id, token, notify]);

  async function loadOlder() {
    const oldest = messages[messages.length - 1];
    if (!oldest || !hasMore || loadingRef.current) return;
    loadingRef.current = true;
    try {
      const result = await api<{ items: Message[]; hasMore: boolean }>(`/conversations/${id}/messages?before=${encodeURIComponent(oldest.createdAt)}&beforeId=${encodeURIComponent(oldest.id)}`, token);
      if (!alive.current) return;
      setMessages(current => { const known = new Set(current.map(item => item.id)); return [...current, ...result.items.reverse().filter(item => !known.has(item.id))]; });
      setHasMore(result.hasMore);
    } catch (e) { if (alive.current) notify(errorMessage(e, "تعذّر تحميل الرسائل الأقدم")); }
    finally { loadingRef.current = false; }
  }

  useEffect(() => { if (!loading) rememberMessages(id, messages, hasMore); }, [id, messages, hasMore, loading]);

  // Also runs after every reconnect, to fetch what arrived meanwhile.
  useEffect(() => { void loadLatest(); }, [loadLatest, ready]);

  useEffect(() => {
    clearMessages(id);
    const state = AppState.addEventListener("change", value => { if (value === "active") clearMessages(id); });
    return () => state.remove();
  }, [id]);
  useEffect(() => { if (!restricted) return; blockScreenshots(true); return () => blockScreenshots(false); }, [restricted]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (typingTimer.current) clearTimeout(typingTimer.current);
      void recordingRef.current?.stopAndUnloadAsync().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    if (!socket || !ready) return;
    const markRead = () => { if (AppState.currentState === "active") socket.emit("message:read", { conversationId: id }); };
    const onNew = (message: Message) => {
      if (message.conversationId !== id) return;
      add(message);
      if (message.senderId === me.id) return;
      setTyping(false); markRead();
      const picture = attachmentsOf(message)[0];
      if (saveMedia.current && picture?.mimeType.startsWith("image/")) void saveImage(id, picture, token).catch(() => undefined);
    };
    const onUpdated = (message: Message) => { if (message.conversationId === id) setMessages(current => current.map(item => item.id === message.id ? { ...item, ...message } : item)); };
    const onDeleted = (payload: { id: string }) => setMessages(current => current.filter(item => item.id !== payload.id));
    const onTyping = (payload: { conversationId: string; userId: string }) => {
      if (payload.conversationId !== id || payload.userId === me.id) return;
      setTyping(true);
      if (typingTimer.current) clearTimeout(typingTimer.current);
      typingTimer.current = setTimeout(() => setTyping(false), 5000);
    };
    const onStopped = (payload: { conversationId: string; userId: string }) => { if (payload.conversationId === id && payload.userId !== me.id) setTyping(false); };
    const onRead = (receipt: { conversationId: string; userId: string; readAt: string }) => { if (receipt.conversationId === id && receipt.userId !== me.id) setReadAt(receipt.readAt); };
    socket.emit("conversation:join", { conversationId: id });
    markRead();
    socket.on("message:new", onNew); socket.on("message:updated", onUpdated); socket.on("message:deleted", onDeleted);
    socket.on("typing:started", onTyping); socket.on("typing:stopped", onStopped); socket.on("message:read_receipt", onRead);
    const state = AppState.addEventListener("change", value => { if (value === "active") markRead(); });
    return () => {
      socket.off("message:new", onNew); socket.off("message:updated", onUpdated); socket.off("message:deleted", onDeleted);
      socket.off("typing:started", onTyping); socket.off("typing:stopped", onStopped); socket.off("message:read_receipt", onRead);
      state.remove();
      socket.emit("conversation:leave", { conversationId: id });
    };
  }, [socket, ready, id, me.id, token, add]);

  useEffect(() => {
    const load = () => { api<{ online: boolean; lastSeenAt: string | null }>(`/conversations/${id}/presence`, token).then(value => { if (alive.current) setPresence(value); }).catch(() => undefined); };
    load();
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, [id, token]);

  function changeDraft(value: string) {
    setDraft(value);
    if (!ready || editing) return;
    if (!value.trim()) { typingSent.current = 0; socket?.emit("typing:stop", { conversationId: id }); }
    else if (Date.now() - typingSent.current > 3000) { typingSent.current = Date.now(); socket?.emit("typing:start", { conversationId: id }); }
  }

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    const target = editing;
    setSending(true); setDraft(""); setEditing(null);
    try {
      if (target) {
        const updated = await api<Message>(`/conversations/${id}/messages/${target.id}`, token, { method: "PATCH", body: JSON.stringify({ body }) });
        setMessages(current => current.map(item => item.id === updated.id ? { ...item, ...updated } : item));
      } else add(await api<Message>(`/conversations/${id}/messages`, token, { method: "POST", body: JSON.stringify({ body }) }));
      typingSent.current = 0;
      socket?.emit("typing:stop", { conversationId: id });
      onChanged();
    } catch (e) { setDraft(current => current || body); setEditing(target); notify(errorMessage(e, "فشل إرسال الرسالة")); }
    finally { if (alive.current) setSending(false); }
  }

  async function upload(file: LocalFile, durationMs?: number) {
    setUploading(true);
    try {
      const form = new FormData();
      // Fields must precede the file so the server knows the kind first.
      if (durationMs !== undefined) form.append("durationMs", String(durationMs));
      form.append("file", file as any);
      const result = await api<{ message: Message; attachment: Attachment }>(`/conversations/${id}/attachments`, token, { method: "POST", body: form });
      add({ ...result.message, attachments: [result.attachment] });
      onChanged();
    } catch (e) { notify(errorMessage(e, "فشل إرسال الملف")); }
    finally { if (alive.current) setUploading(false); }
  }

  async function pick(kind: "camera" | "gallery" | "file") {
    setAttachOpen(false);
    try {
      if (kind === "file") {
        const result = await DocumentPicker.getDocumentAsync({ type: ["application/pdf", "image/jpeg", "image/png", "image/webp"], copyToCacheDirectory: true });
        const file = result.canceled ? null : result.assets[0];
        if (file) await upload({ uri: file.uri, name: file.name, type: file.mimeType || "application/octet-stream" });
        return;
      }
      if (kind === "camera" && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return askForSettings("الكاميرا");
      // Re-encoding below full quality also converts formats such as HEIC to JPEG.
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 0.8 };
      const result = kind === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      const file = result.canceled ? null : result.assets[0];
      if (file) await upload({ uri: file.uri, name: file.fileName || "photo.jpg", type: file.mimeType || "image/jpeg" });
    } catch (e) { notify(errorMessage(e, "تعذّر فتح الملف")); }
  }

  const askForSettings = (what: string) => Alert.alert(`السماح باستخدام ${what}`, `فعّل إذن ${what} لتطبيق وصل من إعدادات الهاتف.`, [
    { text: "ليس الآن", style: "cancel" }, { text: "فتح الإعدادات", onPress: () => { void Linking.openSettings(); } },
  ]);

  async function startRecording() {
    if (startingRef.current || recordingRef.current || uploading || inCall) return;
    startingRef.current = true;
    try {
      const permission = await Audio.requestPermissionsAsync();
      if (!permission.granted) return askForSettings("الميكروفون");
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      const created = await Audio.Recording.createAsync({ ...Audio.RecordingOptionsPresets.HIGH_QUALITY, isMeteringEnabled: false },
        status => { if (status.isRecording && alive.current) setRecordedMs(status.durationMillis); }, 250);
      if (!alive.current) { await created.recording.stopAndUnloadAsync(); return; }
      recordingRef.current = created.recording; setRecordedMs(0); setRecording(created.recording);
    } catch { notify("تعذّر بدء التسجيل."); }
    finally { startingRef.current = false; }
  }

  const finishRecording = useCallback(async (keep: boolean) => {
    const current = recordingRef.current;
    if (!current) return;
    recordingRef.current = null; setRecording(null);
    try {
      const status = await current.stopAndUnloadAsync();
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false });
      const uri = current.getURI();
      if (!uri) return;
      if (keep && status.durationMillis >= MIN_VOICE_MS) await upload({ uri, name: "voice.m4a", type: "audio/mp4" }, Math.round(status.durationMillis));
      else if (keep) notify("التسجيل قصير جداً.");
      await FileSystem.deleteAsync(uri, { idempotent: true });
    } catch { notify("تعذّر حفظ التسجيل."); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, token]);
  useEffect(() => { if (recording && recordedMs >= MAX_VOICE_MS) void finishRecording(true); }, [recording, recordedMs, finishRecording]);

  async function openFile(file: Attachment) {
    if (restricted) return notify("هذه دردشة مقيّدة. لا يمكن إخراج الملفات منها.");
    try {
      const uri = await download(id, file, token);
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: file.mimeType, dialogTitle: file.originalName });
    } catch { notify("تعذّر تنزيل الملف."); }
  }

  async function star(message: Message) {
    const starred = !message.starred;
    try {
      await api(`/conversations/${id}/messages/${message.id}/star`, token, { method: starred ? "PUT" : "DELETE" });
      setMessages(current => current.map(item => item.id === message.id ? { ...item, starred } : item));
    } catch (e) { notify(errorMessage(e, "تعذّر حفظ الرسالة")); }
  }

  function messageMenu(message: Message) {
    const isText = message.body !== ATTACHMENT_BODY;
    const own = message.senderId === me.id;
    const picture = attachmentsOf(message).find(file => file.mimeType.startsWith("image/"));
    const remove = () => Alert.alert("حذف الرسالة؟", "ستُحذف عند الطرفين.", [
      { text: "إلغاء", style: "cancel" },
      { text: "حذف", style: "destructive", onPress: async () => {
        try {
          await api(`/conversations/${id}/messages/${message.id}`, token, { method: "DELETE" });
          setMessages(current => current.filter(item => item.id !== message.id)); onChanged();
        } catch (e) { notify(errorMessage(e, "تعذّر حذف الرسالة")); }
      } },
    ]);
    sheet.open({ actions: [
      { icon: message.starred ? "bookmark" : "bookmark-outline", title: message.starred ? "إلغاء الحفظ" : "حفظ الرسالة", onPress: () => { void star(message); } },
      ...(isText && !restricted ? [{ icon: "copy-outline" as const, title: "نسخ", onPress: () => { void Clipboard.setStringAsync(message.body); } }] : []),
      ...(picture && !restricted ? [{ icon: "download-outline" as const, title: "حفظ الصورة في الهاتف", onPress: () => { void saveImage(id, picture, token).then(() => notify("حُفظت الصورة في هاتفك.")).catch(e => notify(errorMessage(e, "تعذّر حفظ الصورة."))); } }] : []),
      ...(isText && own ? [{ icon: "pencil-outline" as const, title: "تعديل", onPress: () => { setEditing(message); setDraft(message.body); } }] : []),
      ...(own ? [{ icon: "trash-outline" as const, title: "حذف", danger: true, onPress: remove }] : []),
    ] });
  }

  const subtitle = conversation.self ? "رسائلك لنفسك" : typing ? "يكتب الآن…" : presence?.online ? "متصل الآن" : lastSeen(presence?.lastSeenAt ?? null);
  const lastIndexOfDay = useMemo(() => {
    const seen = new Set<string>();
    // The last row of a day in the inverted list is its first message.
    for (let index = messages.length - 1, day = ""; index >= 0; index -= 1) { const key = dayKey(messages[index].createdAt); if (key !== day) { seen.add(messages[index].id); day = key; } }
    return seen;
  }, [messages]);

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <View style={styles.header}>
        <IconButton name="arrow-forward" label="رجوع" color={colors.accent} onPress={onBack} />
        <Pressable accessibilityRole="button" accessibilityLabel="فتح الملف الشخصي" onPress={onProfile} style={{ flex: 1, flexDirection: "row", alignItems: "center" }}>
          <Avatar name={peerName(conversation)} path={(conversation.self ? me.profile : conversation.peer?.profile)?.avatarUrl} token={token} size={42} />
          <View style={{ flex: 1, marginStart: 10 }}>
            <Name verified={!!conversation.peer?.profile?.verifiedAt} style={{ fontFamily: fonts.bold, fontSize: 16 }}>{peerName(conversation)}</Name>
            {!!subtitle && <T numberOfLines={1} style={{ fontSize: 11, lineHeight: 17, color: typing || presence?.online ? colors.accent : colors.muted }}>{subtitle}</T>}
          </View>
        </Pressable>
        {conversation.peer && <>
          <IconButton name="videocam-outline" label="مكالمة فيديو" color={colors.accent} onPress={() => onCall(true)} />
          <IconButton name="call-outline" label="مكالمة صوتية" color={colors.accent} onPress={() => onCall(false)} />
        </>}
      </View>
      {(!!conversation.disappearSeconds || restricted) && <View style={styles.rule}><Ionicons name={restricted ? "shield-half-outline" : "timer-outline"} size={14} color={colors.muted} /><T style={{ fontSize: 11, color: colors.muted }}>{[restricted && "دردشة مقيّدة", conversation.disappearSeconds && `تختفي الرسائل بعد ${disappearText(conversation.disappearSeconds)}`].filter(Boolean).join(" · ")}</T></View>}
      {loading ? <ActivityIndicator color={colors.accent} style={{ flex: 1 }} /> : !messages.length ? (
        <View style={styles.empty}>
          <T style={{ color: colors.muted, textAlign: "center" }}>{failed ? "تعذّر تحميل الرسائل." : conversation.self ? "اكتب لنفسك ملاحظة أو احفظ صورة هنا." : "قل مرحباً 👋"}</T>
          {failed && <Pressable onPress={() => { setLoading(true); void loadLatest(); }}><T style={{ color: colors.accent, padding: 12 }}>إعادة المحاولة</T></Pressable>}
        </View>
      ) : (
        <FlatList
          inverted
          data={messages}
          keyExtractor={item => item.id}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 12, gap: 6 }}
          onEndReached={() => { void loadOlder(); }}
          onEndReachedThreshold={0.4}
          ListFooterComponent={hasMore ? <ActivityIndicator color={colors.accent} style={{ padding: 12 }} /> : null}
          renderItem={({ item }) => {
            const mine = item.senderId === me.id;
            const read = !!readAt && readAt >= item.createdAt;
            return (
              <View>
                {lastIndexOfDay.has(item.id) && <T style={styles.day}>{dayLabel(item.createdAt)}</T>}
                <Pressable onLongPress={() => messageMenu(item)} style={[styles.bubble, mine ? styles.mine : styles.theirs]}>
                  {item.body !== ATTACHMENT_BODY && <T style={{ fontSize: textSize, lineHeight: textSize * 1.6 }}>{item.body}</T>}
                  {translated && !mine && item.body !== ATTACHMENT_BODY && <Translation id={item.id} text={item.body} size={textSize} />}
                  {attachmentsOf(item).map(file => file.mimeType.startsWith("audio/")
                    ? <VoicePlayer key={file.id} attachment={file} conversationId={id} token={token} onError={notify} />
                    : file.mimeType.startsWith("image/") ? (
                      <Pressable key={file.id} accessibilityRole="imagebutton" accessibilityLabel="فتح الصورة" onPress={() => setImage(file)} onLongPress={() => messageMenu(item)}>
                        <Image source={mediaSource(`/conversations/${id}/attachments/${file.id}`, token)} style={styles.photo} />
                      </Pressable>
                    ) : (
                      <Pressable key={file.id} accessibilityRole="button" accessibilityLabel={`فتح ${file.originalName}`} onPress={() => { void openFile(file); }} onLongPress={() => messageMenu(item)} style={styles.file}>
                        <View style={styles.pdf}><T style={styles.pdfText}>PDF</T></View>
                        <View style={{ flexShrink: 1 }}><T numberOfLines={2} style={{ fontFamily: fonts.medium }}>{file.originalName}</T><T style={styles.meta}>{fileSize(file.size)}</T></View>
                      </Pressable>
                    ))}
                  <View style={styles.stamp}>
                    {item.starred && <Ionicons name="bookmark" size={11} color="#a9bcbf" />}
                    {item.editedAt && <T style={styles.meta}>معدّلة</T>}
                    <T style={styles.meta}>{clock(item.createdAt)}</T>
                    {mine && !conversation.self && <Ionicons name={read ? "checkmark-done" : "checkmark"} size={15} color={read ? colors.accent : colors.muted} />}
                  </View>
                </Pressable>
              </View>
            );
          }}
        />
      )}
      {uploading && <View style={styles.notice}><ActivityIndicator size="small" color={colors.accent} /><T style={{ color: colors.muted, fontSize: 12 }}>جارٍ الإرسال…</T></View>}
      {editing && <View style={styles.notice}><Ionicons name="pencil" size={16} color={colors.accent} /><T numberOfLines={1} style={{ flex: 1, fontSize: 12 }}>تعديل: {editing.body}</T><IconButton name="close" size={18} label="إلغاء التعديل" onPress={() => { setEditing(null); setDraft(""); }} /></View>}
      {!conversation.peer && !conversation.self ? <T style={{ textAlign: "center", color: colors.muted, padding: 18 }}>هذا الحساب محذوف. لا يمكن المراسلة.</T> : <View style={styles.composer}>
        {recording ? <>
          <IconButton name="trash-outline" label="إلغاء التسجيل" color={colors.danger} onPress={() => { void finishRecording(false); }} />
          <View style={[styles.field, { justifyContent: "center", gap: 10 }]}><View style={styles.recordDot} /><T accessibilityLiveRegion="none">جارٍ التسجيل {duration(recordedMs)}</T></View>
          <RoundButton name="send" label="إرسال التسجيل" flip onPress={() => { void finishRecording(true); }} />
        </> : <>
          <View style={styles.field}>
            <TextInput accessibilityLabel="اكتب رسالة" value={draft} onChangeText={changeDraft} placeholder="اكتب رسالة…" placeholderTextColor={colors.muted} multiline maxLength={10000} style={styles.input} />
            <IconButton name="attach" label="إرفاق" color={colors.muted} onPress={() => setAttachOpen(true)} disabled={uploading || !!editing} />
          </View>
          {draft.trim() || editing ? <RoundButton name="send" label="إرسال" flip busy={sending} onPress={() => { void send(); }} />
            : <RoundButton name="mic" label="تسجيل رسالة صوتية" onPress={() => { void startRecording(); }} />}
        </>}
      </View>}
      <Modal visible={attachOpen} transparent animationType="fade" onRequestClose={() => setAttachOpen(false)}>
        <Pressable accessibilityLabel="إغلاق" style={styles.scrim} onPress={() => setAttachOpen(false)}>
          <View style={styles.attachments}>
            {([["camera", "camera", "الكاميرا"], ["gallery", "images", "الصور"], ["file", "document-text", "ملف"]] as const).map(([kind, icon, label]) => (
              <Pressable key={kind} accessibilityRole="button" onPress={() => { void pick(kind); }} style={styles.option}>
                <View style={styles.optionIcon}><Ionicons name={icon} size={25} color={colors.accent} /></View><T>{label}</T>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>
      {image && <ImageViewer conversationId={id} file={image} token={token} notify={notify} restricted={restricted} onClose={() => setImage(null)} />}
      {sheet.node}
    </KeyboardAvoidingView>
  );
}

/** The Arabic text under a message, made on this phone. */
function Translation({ id, text, size }: { id: string; text: string; size: number }) {
  const [arabic, setArabic] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    toArabic(id, text).then(value => { if (!cancelled) setArabic(value); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [id, text]);
  return arabic ? <T style={{ fontSize: size, lineHeight: size * 1.6, color: colors.accent, borderTopWidth: 1, borderColor: "rgba(255,255,255,0.12)", marginTop: 4 }}>{arabic}</T> : null;
}

function RoundButton({ name, label, onPress, busy, flip }: { name: IconName; label: string; onPress: () => void; busy?: boolean; flip?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} disabled={busy}>
      <LinearGradient colors={["#3ff5e8", "#0fd0c3"]} style={styles.round}>
        {busy ? <ActivityIndicator color={colors.onAccent} /> : <Ionicons name={name} size={23} color={colors.onAccent} style={flip && { transform: [{ scaleX: -1 }] }} />}
      </LinearGradient>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { height: 64, flexDirection: "row", alignItems: "center", paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: colors.line },
  rule: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 4, backgroundColor: colors.surface },
  empty: { flex: 1, alignItems: "center", justifyContent: "center" },
  day: { alignSelf: "center", textAlign: "center", fontSize: 12, paddingHorizontal: 14, paddingVertical: 3, borderRadius: 10, backgroundColor: colors.raised, marginVertical: 10, overflow: "hidden" },
  bubble: { maxWidth: "82%", borderRadius: 16, paddingHorizontal: 12, paddingTop: 7, paddingBottom: 6 },
  // As in the approved design: the other person at the start (right), mine at the end (left).
  mine: { alignSelf: "flex-end", backgroundColor: colors.mine, borderBottomEndRadius: 4 },
  theirs: { alignSelf: "flex-start", backgroundColor: colors.theirs, borderTopStartRadius: 4 },
  stamp: { flexDirection: "row", alignItems: "center", alignSelf: "flex-end", gap: 5 },
  meta: { fontSize: 10, lineHeight: 16, color: "#a9bcbf" },
  photo: { width: 230, height: 230, borderRadius: 12, marginVertical: 3, backgroundColor: colors.raised },
  file: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 },
  pdf: { width: 40, height: 46, borderRadius: 8, backgroundColor: "#e5383b", alignItems: "center", justifyContent: "center" },
  pdfText: { fontFamily: fonts.bold, fontSize: 11 },
  notice: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 18, paddingVertical: 4 },
  composer: { flexDirection: "row", alignItems: "flex-end", gap: 8, padding: 10 },
  field: { flex: 1, flexDirection: "row", alignItems: "center", minHeight: 50, borderRadius: 25, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 6 },
  input: { flex: 1, maxHeight: 120, paddingHorizontal: 12, paddingVertical: 8, fontFamily: fonts.regular, fontSize: 15, color: colors.text, textAlign: "right" },
  round: { width: 50, height: 50, borderRadius: 25, alignItems: "center", justifyContent: "center" },
  recordDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger },
  scrim: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.5)" },
  attachments: { margin: 14, marginBottom: 76, padding: 20, flexDirection: "row", justifyContent: "space-around", ...shared.card },
  option: { alignItems: "center", gap: 6 },
  optionIcon: { width: 58, height: 58, borderRadius: 29, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.accentDark, alignItems: "center", justifyContent: "center" },
});
