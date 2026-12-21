import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator, Alert, FlatList, KeyboardAvoidingView, Platform, Pressable, Switch,
  ScrollView, StatusBar, StyleSheet, Text, TextInput, View
} from "react-native";
import * as SecureStore from "expo-secure-store";
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system";
import * as Sharing from "expo-sharing";
import { SafeAreaView } from "react-native-safe-area-context";
import { io, Socket } from "socket.io-client";
import { api, errorMessage, isSessionExpired } from "./src/api";
import { API_URL, SOCKET_URL } from "./src/config";

const SESSION_KEY = "wasl_session";

type Profile = { displayName: string; username?: string | null; avatarUrl?: string | null; bio?: string | null };
type Me = { id: string; waslId: string; profile: Profile };
type PrivacySettings = { lastSeenVisibility: "EVERYONE" | "CONTACTS" | "NOBODY"; profileVisibility: "EVERYONE" | "CONTACTS" | "NOBODY"; aboutVisibility: "EVERYONE" | "CONTACTS" | "NOBODY"; readReceipts: boolean };
type Attachment = { id: string; originalName: string; mimeType: string; size: number };
type DeviceSession = { id: string; deviceName?: string | null; deviceType?: string | null; lastSeenAt: string; createdAt: string; expiresAt: string; isCurrent: boolean };
type Message = { id: string; conversationId?: string; senderId: string; body: string; createdAt: string; editedAt?: string | null; attachment?: Attachment; attachments?: Attachment[] };
type Conversation = {
  id: string; peer?: { waslId: string; profile?: Profile } | null;
  lastMessage?: Message | null;
};

const ATTACHMENT_BODY = "[attachment]";

export default function App() {
  const [token, setToken] = useState("");
  const [me, setMe] = useState<Me | null>(null);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [targetId, setTargetId] = useState("");
  const [draft, setDraft] = useState("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [active, setActive] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [readAtByConversation, setReadAtByConversation] = useState<Record<string, string>>({});
  const [peerTyping, setPeerTyping] = useState(false);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [connectAttempt, setConnectAttempt] = useState(0);
  const [error, setError] = useState("");
  const [socketState, setSocketState] = useState("غير متصل");
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [privacy, setPrivacy] = useState<PrivacySettings>({ lastSeenVisibility: "CONTACTS", profileVisibility: "EVERYONE", aboutVisibility: "CONTACTS", readReceipts: true });
  const [blockedUsers, setBlockedUsers] = useState<any[]>([]);
  const [deviceSessions, setDeviceSessions] = useState<DeviceSession[]>([]);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [profileUsername, setProfileUsername] = useState("");
  const [profileBio, setProfileBio] = useState("");
  const socketRef = useRef<Socket | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const historyRequestRef = useRef(0);
  const readyRef = useRef(false);
  const meIdRef = useRef<string | null>(null);
  const peerTypingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    meIdRef.current = me?.id ?? null;
  }, [me?.id]);

  const loadConversations = useCallback(async (auth = token) => {
    if (!auth) return;
    const rows = await api<Conversation[]>("/conversations", auth);
    setConversations(rows);
  }, [token]);

  const loadHistory = useCallback(async (conversation: Conversation, auth = token) => {
    const requestId = ++historyRequestRef.current;
    setHistoryLoading(true);
    setMessages([]);
    setHistoryHasMore(false);
    try {
      const result = await api<{ items: Message[]; hasMore: boolean }>(`/conversations/${conversation.id}/messages`, auth);
      if (requestId !== historyRequestRef.current || activeIdRef.current !== conversation.id) return;
      setMessages(result.items);
      setHistoryHasMore(result.hasMore);
    } finally {
      if (requestId === historyRequestRef.current) setHistoryLoading(false);
    }
  }, [token]);

  const loadOlderMessages = useCallback(async () => {
    if (!active || !historyHasMore || historyLoading || messages.length === 0) return;
    const conversationId = active.id;
    const requestId = historyRequestRef.current;
    const oldest = messages[0];
    setHistoryLoading(true);
    try {
      const result = await api<{ items: Message[]; hasMore: boolean }>(
        `/conversations/${active.id}/messages?before=${encodeURIComponent(oldest.createdAt)}&beforeId=${encodeURIComponent(oldest.id)}`, token
      );
      if (requestId !== historyRequestRef.current || activeIdRef.current !== conversationId) return;
      setMessages(current => {
        const known = new Set(current.map(message => message.id));
        return [...result.items.filter(message => !known.has(message.id)), ...current];
      });
      setHistoryHasMore(result.hasMore);
    } catch (e) {
      setError(errorMessage(e, "تعذّر تحميل الرسائل الأقدم"));
    } finally {
      if (requestId === historyRequestRef.current) setHistoryLoading(false);
    }
  }, [active, historyHasMore, historyLoading, messages, token]);

  useEffect(() => {
    SecureStore.getItemAsync(SESSION_KEY)
      .then(saved => { if (saved) setToken(saved); })
      .catch(() => undefined)
      .finally(() => setRestoring(false));
  }, []);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const profile = await api<Me>("/me", token);
        if (cancelled) return;
        setMe(profile);
        await loadConversations(token);
        await loadSafety();
      } catch (e) {
        // Only the server can end a session. Being offline must not sign the user out.
        if (isSessionExpired(e)) {
          await SecureStore.deleteItemAsync(SESSION_KEY);
          if (!cancelled) { setToken(""); setMe(null); }
        }
        if (!cancelled) setError(errorMessage(e, "انتهت الجلسة"));
      }
    })();
    return () => { cancelled = true; };
  }, [token, loadConversations, connectAttempt]);

  useEffect(() => {
    if (!token || !API_URL) return;
    const socket = io(SOCKET_URL, {
      auth: { token }, transports: ["websocket", "polling"]
    });
    socketRef.current = socket;
    socket.on("connect", () => setSocketState("متصل"));
    socket.on("disconnect", () => { readyRef.current = false; setSocketState("غير متصل"); });
    socket.on("messaging:ready", () => {
      readyRef.current = true;
      if (activeIdRef.current) {
        socket.emit("conversation:join", { conversationId: activeIdRef.current });
        socket.emit("message:read", { conversationId: activeIdRef.current });
      }
    });
    socket.on("messaging:error", (payload: { message?: string }) => setError(payload?.message || "تعذّر الاتصال"));
    socket.on("message:new", (message: Message) => {
      if (activeIdRef.current === message.conversationId) {
        setMessages(current => current.some(item => item.id === message.id) ? current : [...current, message]);
        if (message.senderId !== meIdRef.current) {
          socket.emit("message:read", { conversationId: message.conversationId });
        }
      }
    });
    socket.on("conversation:activity", () => { loadConversations().catch(() => undefined); });
    socket.on("message:updated", (message: Message) => {
      if (activeIdRef.current !== message.conversationId) return;
      setMessages(current => current.map(item => item.id === message.id ? { ...item, ...message } : item));
    });
    socket.on("message:deleted", (payload: { id: string }) => {
      setMessages(current => current.filter(item => item.id !== payload.id));
    });
    socket.on("typing:started", (payload: { conversationId: string; userId: string }) => {
      if (payload.conversationId !== activeIdRef.current || payload.userId === meIdRef.current) return;
      if (peerTypingTimeoutRef.current) clearTimeout(peerTypingTimeoutRef.current);
      setPeerTyping(true);
      peerTypingTimeoutRef.current = setTimeout(() => {
        setPeerTyping(false);
        peerTypingTimeoutRef.current = null;
      }, 4000);
    });
    socket.on("typing:stopped", (payload: { conversationId: string; userId: string }) => {
      if (payload.conversationId !== activeIdRef.current || payload.userId === meIdRef.current) return;
      if (peerTypingTimeoutRef.current) clearTimeout(peerTypingTimeoutRef.current);
      peerTypingTimeoutRef.current = null;
      setPeerTyping(false);
    });
    socket.on("message:read_receipt", (receipt: { conversationId: string; userId: string; readAt: string }) => {
      if (receipt.userId !== meIdRef.current) {
        setReadAtByConversation(current => ({
          ...current,
          [receipt.conversationId]: !current[receipt.conversationId] || current[receipt.conversationId] < receipt.readAt
            ? receipt.readAt
            : current[receipt.conversationId]
        }));
      }
    });
    return () => {
      readyRef.current = false;
      if (peerTypingTimeoutRef.current) clearTimeout(peerTypingTimeoutRef.current);
      peerTypingTimeoutRef.current = null;
      setPeerTyping(false);
      socket.disconnect();
      socketRef.current = null;
    };
  }, [token, loadConversations]);

  useEffect(() => {
    activeIdRef.current = active?.id ?? null;
    if (peerTypingTimeoutRef.current) clearTimeout(peerTypingTimeoutRef.current);
    peerTypingTimeoutRef.current = null;
    setPeerTyping(false);
    if (active?.id && readyRef.current) {
      socketRef.current?.emit("conversation:join", { conversationId: active.id });
      socketRef.current?.emit("message:read", { conversationId: active.id });
    }
  }, [active?.id]);

  async function loadSafety() {
    try {
      const [settings, blocks, sessions] = await Promise.all([
        api<PrivacySettings>("/safety/privacy", token),
        api<any[]>("/safety/blocks", token),
        api<DeviceSession[]>("/sessions", token)
      ]);
      setPrivacy(settings); setBlockedUsers(blocks); setDeviceSessions(sessions);
    } catch (e) { setError(errorMessage(e, "تعذر تحميل إعدادات الأمان")); }
  }

  async function savePrivacy(patch: Partial<PrivacySettings>) {
    try { setPrivacy(await api<PrivacySettings>("/safety/privacy", token, { method: "PATCH", body: JSON.stringify(patch) })); }
    catch (e) { setError(errorMessage(e, "تعذر حفظ الخصوصية")); }
  }

  async function saveProfile() {
    setBusy(true); setError("");
    try {
      const profile = await api<Profile>("/me/profile", token, { method: "PATCH", body: JSON.stringify({ displayName: profileName.trim(), username: profileUsername.trim() || null, bio: profileBio }) });
      setMe(current => current ? { ...current, profile } : current);
      setProfileOpen(false);
    } catch (e) { setError(errorMessage(e, "تعذر حفظ الملف الشخصي")); }
    finally { setBusy(false); }
  }

  async function blockActiveUser() {
    const waslId = active?.peer?.waslId;
    if (!waslId) return;
    Alert.alert("حظر المستخدم", "لن تتمكنوا من مراسلة بعضكما بعد الحظر.", [
      { text: "إلغاء", style: "cancel" },
      { text: "حظر", style: "destructive", onPress: async () => {
        try {
          await api("/safety/blocks", token, { method: "POST", body: JSON.stringify({ targetWaslId: waslId }) });
          if (activeIdRef.current && readyRef.current) socketRef.current?.emit("conversation:leave", { conversationId: activeIdRef.current });
          activeIdRef.current = null;
          setActive(null); setMessages([]); await loadSafety(); await loadConversations();
        } catch (e) { setError(errorMessage(e, "تعذر حظر المستخدم")); }
      } }
    ]);
  }

  async function unblockUser(waslId: string) {
    try {
      await api("/safety/blocks/" + waslId, token, { method: "DELETE" });
      await loadSafety(); await loadConversations();
    } catch (e) { setError(errorMessage(e, "تعذر إلغاء الحظر")); }
  }

  async function revokeDeviceSession(id: string) {
    try {
      await api("/sessions/" + id, token, { method: "DELETE" });
      await loadSafety();
    } catch (e) { setError(errorMessage(e, "تعذر إنهاء الجلسة")); }
  }

  async function reportActiveUser() {
    const waslId = active?.peer?.waslId;
    if (!waslId) return;
    try {
      await api("/safety/reports", token, { method: "POST", body: JSON.stringify({ targetWaslId: waslId, reason: "SPAM" }) });
      setError("تم إرسال البلاغ للمراجعة");
    } catch (e) { setError(errorMessage(e, "تعذر إرسال البلاغ")); }
  }

  async function authenticate() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("اكتب بريداً إلكترونياً صحيحاً.");
    if (password.length < 10) return setError("كلمة المرور يجب أن تكون 10 أحرف على الأقل.");
    if (mode === "register" && displayName.trim().length < 2) return setError("اكتب الاسم الظاهر (حرفان على الأقل).");
    setBusy(true); setError("");
    try {
      const data = await api<{ session: { token: string } }>(
        mode === "register" ? "/auth/register" : "/auth/login",
        undefined,
        { method: "POST", body: JSON.stringify({
          email: email.trim(), password,
          ...(mode === "register" ? { displayName: displayName.trim() } : {}),
          deviceName: "WASL Mobile", deviceType: Platform.OS.toUpperCase()
        }) }
      );
      await SecureStore.setItemAsync(SESSION_KEY, data.session.token, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
      setPassword("");
      setToken(data.session.token);
    } catch (e) { setError(errorMessage(e, "فشل تسجيل الدخول")); }
    finally { setBusy(false); }
  }

  async function openConversation(item: Conversation) {
    activeIdRef.current = item.id;
    setActive(item); setError("");
    try {
      await loadHistory(item);
      if (readyRef.current) {
        socketRef.current?.emit("conversation:join", { conversationId: item.id });
        socketRef.current?.emit("message:read", { conversationId: item.id });
      }
    } catch (e) { setError(errorMessage(e, "تعذّر تحميل الرسائل")); }
  }

  async function startConversation() {
    const normalized = targetId.trim().toUpperCase();
    if (!normalized) return;
    setBusy(true); setError("");
    try {
      await api("/conversations/direct", token, {
        method: "POST", body: JSON.stringify({ targetWaslId: normalized })
      });
      const rows = await api<Conversation[]>("/conversations", token);
      setConversations(rows);
      const found = rows.find(row => row.peer?.waslId === normalized);
      if (found) await openConversation(found);
      setTargetId("");
    } catch (e) { setError(errorMessage(e, "تعذّر بدء المحادثة")); }
    finally { setBusy(false); }
  }

  async function sendMessage() {
    if (!active || !draft.trim()) return;
    const body = draft.trim(); setDraft("");
    try {
      const message = await api<Message>(`/conversations/${active.id}/messages`, token, {
        method: "POST", body: JSON.stringify({ body })
      });
      setMessages(current => current.some(item => item.id === message.id) ? current : [...current, message]);
      await loadConversations();
    } catch (e) {
      setDraft(body);
      setError(errorMessage(e, "فشل إرسال الرسالة"));
    }
  }

  async function downloadAttachment(file: Attachment) {
    if (!active) return;
    try {
      setBusy(true); setError("");
      const safeName = file.originalName.split(/[\\\\/]/).pop()?.replace(/[\u0000-\u001f]/g, "_") || "wasl-file";
      const target = `${FileSystem.cacheDirectory || ""}${safeName}`;
      const result = await FileSystem.downloadAsync(
        `${API_URL}/conversations/${active.id}/attachments/${file.id}`,
        target,
        { headers: { Authorization: `Bearer ${token}` } }
      );
      if (result.status < 200 || result.status >= 300) throw new Error("تعذر تنزيل المرفق");
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(result.uri, { mimeType: file.mimeType, dialogTitle: file.originalName });
      else setError("تم تنزيل الملف، لكن المشاركة غير متاحة على هذا الجهاز.");
    } catch (e) { setError(errorMessage(e, "فشل تنزيل الملف")); }
    finally { setBusy(false); }
  }

  async function pickAndSendAttachment() {
    if (!active || busy) return;
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: ["image/jpeg", "image/png", "image/webp", "application/pdf"], copyToCacheDirectory: true, multiple: false });
      if (picked.canceled || !picked.assets?.[0]) return;
      const file = picked.assets[0];
      const form = new FormData();
      form.append("file", { uri: file.uri, name: file.name, type: file.mimeType || "application/octet-stream" } as any);
      setBusy(true); setError("");
      const result = await api<{ message: Message; attachment: Attachment }>(`/conversations/${active.id}/attachments`, token, { method: "POST", body: form });
      setMessages(current => current.some(item => item.id === result.message.id) ? current : [...current, { ...result.message, attachment: result.attachment }]);
      await loadConversations();
    } catch (e) { setError(errorMessage(e, "فشل إرفاق الملف")); }
    finally { setBusy(false); }
  }

  async function logout() {
    socketRef.current?.disconnect();
    try {
      await api("/sessions/current", token, { method: "DELETE" });
    } catch {
      // Always clear the local session, even when the API is unreachable.
    } finally {
      await SecureStore.deleteItemAsync(SESSION_KEY);
      setToken(""); setMe(null); setActive(null); setMessages([]); setConversations([]);
    }
  }

  const title = active?.peer?.profile?.displayName || active?.peer?.waslId || "المحادثة";

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#080d12" />
      {restoring || (token && !me) ? (
        <View style={[styles.center, { alignItems: "center" }]}>
          <Text style={styles.brand}>WASL<Text style={styles.dot}>.</Text></Text>
          {error ? (
            <>
              <Text style={[styles.muted, { marginTop: 18 }]}>{error}</Text>
              <Pressable style={[styles.primary, { paddingHorizontal: 32 }]} onPress={() => { setError(""); setConnectAttempt(value => value + 1); }}><Text style={styles.primaryText}>إعادة المحاولة</Text></Pressable>
              <Pressable style={{ padding: 16 }} onPress={() => { setError(""); void logout(); }}><Text style={styles.logout}>تسجيل الخروج</Text></Pressable>
            </>
          ) : <ActivityIndicator color="#25dfcf" style={{ marginTop: 24 }} />}
        </View>
      ) : !token || !me ? (
        <KeyboardAvoidingView style={styles.center} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={styles.authCard}>
            <View style={styles.logo}><Text style={styles.logoText}>W</Text></View>
            <Text style={styles.brand}>WASL<Text style={styles.dot}>.</Text></Text>
            <Text style={styles.muted}>مساحتك الخاصة للتواصل</Text>
            <View style={styles.tabs}>
              <Pressable onPress={() => { setMode("login"); setError(""); }} style={[styles.tab, mode === "login" && styles.tabActive]}><Text style={styles.tabText}>دخول</Text></Pressable>
              <Pressable onPress={() => { setMode("register"); setError(""); }} style={[styles.tab, mode === "register" && styles.tabActive]}><Text style={styles.tabText}>حساب جديد</Text></Pressable>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled">
              {mode === "register" && <TextInput value={displayName} onChangeText={setDisplayName} placeholder="الاسم الظاهر" placeholderTextColor="#71858e" style={styles.input} />}
              <TextInput value={email} onChangeText={setEmail} placeholder="البريد الإلكتروني" placeholderTextColor="#71858e" autoCapitalize="none" keyboardType="email-address" style={styles.input} />
              <TextInput value={password} onChangeText={setPassword} placeholder="كلمة المرور (10 أحرف على الأقل)" placeholderTextColor="#71858e" secureTextEntry style={styles.input} />
              {!!error && <Text style={styles.error}>{error}</Text>}
              <Pressable disabled={busy} onPress={authenticate} style={styles.primary}>
                {busy ? <ActivityIndicator color="#05201f" /> : <Text style={styles.primaryText}>{mode === "login" ? "دخول إلى WASL" : "إنشاء حساب WASL"}</Text>}
              </Pressable>
            </ScrollView>
            <Text style={styles.tiny}>يتم حفظ جلسة الدخول على هذا الجهاز.</Text>
          </View>
        </KeyboardAvoidingView>
      ) : (
        <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
          <View style={styles.header}>
            <View style={styles.brandRow}><View style={styles.smallLogo}><Text style={styles.logoTextSmall}>W</Text></View><Text style={styles.headerBrand}>WASL<Text style={styles.dot}>.</Text></Text></View>
            <Text style={styles.connection}>{socketState}</Text>
            <Pressable onPress={logout}><Text style={styles.logout}>خروج</Text></Pressable>
          </View>
          {!active ? (
            <View style={styles.listScreen}>
              <Text style={styles.heading}>أهلاً {me.profile?.displayName || "بك"}</Text>
              <View style={styles.idCard}>
                <Text style={styles.mutedSmall}>معرّف WASL الخاص بك</Text>
                <Text selectable style={styles.waslId}>{me.waslId}</Text>
              </View>
              <Pressable style={styles.safetyToggle} onPress={() => {
                setProfileName(me.profile?.displayName || "");
                setProfileUsername(me.profile?.username || "");
                setProfileBio(me.profile?.bio || "");
                setProfileOpen(value => !value);
              }}><Text style={styles.safetyText}>{profileOpen ? "إغلاق تعديل الملف الشخصي" : "تعديل الملف الشخصي"}</Text></Pressable>
              {profileOpen && <View style={styles.safetyPanel}>
                <Text style={styles.sectionTitle}>الاسم الظاهر</Text>
                <TextInput value={profileName} onChangeText={setProfileName} maxLength={60} placeholder="اسمك" placeholderTextColor="#71858e" style={styles.input} />
                <Text style={styles.sectionTitle}>اسم المستخدم</Text>
                <TextInput value={profileUsername} onChangeText={setProfileUsername} autoCapitalize="none" maxLength={24} placeholder="username (3-24)" placeholderTextColor="#71858e" style={styles.input} />
                <Text style={styles.sectionTitle}>النبذة</Text>
                <TextInput value={profileBio} onChangeText={setProfileBio} maxLength={160} multiline placeholder="اكتب نبذة قصيرة عنك" placeholderTextColor="#71858e" style={styles.input} />
                <Pressable disabled={busy || profileName.trim().length < 2} onPress={saveProfile} style={styles.primary}><Text style={styles.primaryText}>{busy ? "جارٍ الحفظ..." : "حفظ التعديلات"}</Text></Pressable>
              </View>}
              <View style={styles.newChat}>
                <TextInput value={targetId} onChangeText={setTargetId} placeholder="أدخل WASL ID لبدء محادثة" placeholderTextColor="#71858e" autoCapitalize="characters" style={[styles.input, styles.flexInput]} />
                <Pressable onPress={startConversation} disabled={busy} style={styles.addButton}><Text style={styles.addText}>+</Text></Pressable>
              </View>
              <Pressable style={styles.safetyToggle} onPress={() => setSafetyOpen(value => !value)}><Text style={styles.safetyText}>{safetyOpen ? "إغلاق الخصوصية والأمان" : "الخصوصية والأمان"}</Text></Pressable>
              {safetyOpen && <View style={styles.safetyPanel}>
                <Text style={styles.sectionTitle}>آخر ظهور: {privacy.lastSeenVisibility === "EVERYONE" ? "الجميع" : privacy.lastSeenVisibility === "CONTACTS" ? "جهات الاتصال" : "لا أحد"}</Text>
                <View style={styles.privacyChoices}>{(["EVERYONE", "CONTACTS", "NOBODY"] as const).map(value => <Pressable key={value} onPress={() => savePrivacy({ lastSeenVisibility: value })}><Text style={styles.safetyText}>{value === "EVERYONE" ? "الجميع" : value === "CONTACTS" ? "جهات الاتصال" : "لا أحد"}</Text></Pressable>)}</View>
                <Text style={styles.sectionTitle}>الصورة الشخصية: {privacy.profileVisibility === "EVERYONE" ? "الجميع" : privacy.profileVisibility === "CONTACTS" ? "جهات الاتصال" : "لا أحد"}</Text>
                <View style={styles.privacyChoices}>{(["EVERYONE", "CONTACTS", "NOBODY"] as const).map(value => <Pressable key={value} onPress={() => savePrivacy({ profileVisibility: value })}><Text style={styles.safetyText}>{value === "EVERYONE" ? "الجميع" : value === "CONTACTS" ? "جهات الاتصال" : "لا أحد"}</Text></Pressable>)}</View>
                <Text style={styles.sectionTitle}>النبذة الشخصية: {privacy.aboutVisibility === "EVERYONE" ? "الجميع" : privacy.aboutVisibility === "CONTACTS" ? "جهات الاتصال" : "لا أحد"}</Text>
                <View style={styles.privacyChoices}>{(["EVERYONE", "CONTACTS", "NOBODY"] as const).map(value => <Pressable key={value} onPress={() => savePrivacy({ aboutVisibility: value })}><Text style={styles.safetyText}>{value === "EVERYONE" ? "الجميع" : value === "CONTACTS" ? "جهات الاتصال" : "لا أحد"}</Text></Pressable>)}</View>
                <View style={styles.privacySwitch}><Text style={styles.safetyText}>مؤشرات القراءة</Text><Switch value={privacy.readReceipts} onValueChange={value => savePrivacy({ readReceipts: value })} /></View>
                <Text style={styles.sectionTitle}>الأجهزة والجلسات النشطة</Text>
                {deviceSessions.map(item => <View key={item.id} style={styles.blockedRow}>
                  <View style={{ flex: 1 }}><Text style={styles.preview}>{item.deviceName || item.deviceType || "جهاز غير معروف"}{item.isCurrent ? " · هذا الجهاز" : ""}</Text><Text style={styles.tiny}>آخر نشاط: {new Date(item.lastSeenAt).toLocaleString("ar")}</Text></View>
                  {!item.isCurrent && <Pressable onPress={() => revokeDeviceSession(item.id)}><Text style={styles.logout}>إنهاء</Text></Pressable>}
                </View>)}
                <Text style={styles.sectionTitle}>المحظورون</Text>
                {blockedUsers.map(item => <View key={item.blocked.waslId} style={styles.blockedRow}><Text style={styles.preview}>{item.blocked.profile?.displayName || item.blocked.waslId}</Text><Pressable onPress={() => unblockUser(item.blocked.waslId)}><Text style={styles.safetyText}>إلغاء الحظر</Text></Pressable></View>)}
                {!blockedUsers.length && <Text style={styles.preview}>لا يوجد محظورون.</Text>}
              </View>}
              <Text style={styles.sectionTitle}>المحادثات</Text>
              <FlatList
                data={conversations}
                keyExtractor={item => item.id}
                contentContainerStyle={styles.conversationList}
                ListEmptyComponent={<Text style={styles.empty}>ما عندك محادثات لسه. ابدأ باستخدام WASL ID.</Text>}
                renderItem={({ item }) => (
                  <Pressable onPress={() => openConversation(item)} style={styles.conversation}>
                    <View style={styles.avatar}><Text style={styles.avatarText}>{(item.peer?.profile?.displayName || item.peer?.waslId || "W").slice(0,1)}</Text></View>
                    <View style={styles.conversationBody}>
                      <Text style={styles.conversationName}>{item.peer?.profile?.displayName || item.peer?.waslId || "محادثة"}</Text>
                      <Text numberOfLines={1} style={styles.preview}>{item.lastMessage?.body === ATTACHMENT_BODY ? "📎 مرفق" : item.lastMessage?.body || "ابدأ المحادثة الآن"}</Text>
                    </View>
                  </Pressable>
                )}
              />
            </View>
          ) : (
            <>
              <View style={styles.chatHeader}>
                <Pressable onPress={() => { const conversationId = activeIdRef.current; if (conversationId && readyRef.current) socketRef.current?.emit("conversation:leave", { conversationId }); historyRequestRef.current += 1; activeIdRef.current = null; setHistoryLoading(false); setMessages([]); setHistoryHasMore(false); setActive(null); }}><Text style={styles.back}>رجوع</Text></Pressable>
                <View style={styles.chatTitle}><Text style={styles.conversationName}>{title}</Text><Text style={styles.preview}>{peerTyping ? "يكتب الآن..." : active.peer?.waslId}</Text></View><Pressable onPress={reportActiveUser}><Text style={styles.safetyText}>إبلاغ</Text></Pressable><Pressable onPress={blockActiveUser}><Text style={styles.logout}>حظر</Text></Pressable>
              </View>
              {historyHasMore && <Pressable onPress={loadOlderMessages} disabled={historyLoading} style={styles.loadOlder}>
                {historyLoading ? <ActivityIndicator color="#25dfcf" /> : <Text style={styles.safetyText}>تحميل الرسائل الأقدم</Text>}
              </Pressable>}
              <FlatList
                style={styles.messages}
                contentContainerStyle={styles.messageContent}
                data={messages}
                keyExtractor={item => item.id}
                renderItem={({ item }) => (
                  <View style={[styles.messageRow, item.senderId === me.id ? styles.mine : styles.theirs]}>
                    <View style={[styles.bubble, item.senderId === me.id ? styles.mineBubble : styles.theirBubble]}>
                      {item.body !== ATTACHMENT_BODY && <Text style={styles.messageText}>{item.body}</Text>}
                      {(item.attachments || (item.attachment ? [item.attachment] : [])).map(file => <Pressable key={file.id} disabled={busy} onPress={() => downloadAttachment(file)}><Text style={styles.attachmentText}>📎 {file.originalName} · {(file.size / 1024).toFixed(1)} KB · تنزيل</Text></Pressable>)}
                      <Text style={styles.messageTime}>{new Date(item.createdAt).toLocaleTimeString("ar", { hour: "2-digit", minute: "2-digit" })}{item.senderId === me.id && readAtByConversation[active.id] && new Date(readAtByConversation[active.id]).getTime() >= new Date(item.createdAt).getTime() ? " · تمت القراءة" : ""}</Text>
                    </View>
                  </View>
                )}
                ListEmptyComponent={<Text style={styles.empty}>ابدأ أول محادثة بينكما.</Text>}
              />
              <View style={styles.composer}>
                <Pressable onPress={pickAndSendAttachment} disabled={busy} style={styles.attachButton}><Text style={styles.sendText}>📎</Text></Pressable>
                <TextInput
                  value={draft}
                  onChangeText={value => {
                    setDraft(value);
                    if (active && readyRef.current) {
                      socketRef.current?.emit(value.trim() ? "typing:start" : "typing:stop", { conversationId: active.id });
                    }
                  }}
                  onBlur={() => { if (active && readyRef.current) socketRef.current?.emit("typing:stop", { conversationId: active.id }); }}
                  placeholder="اكتب رسالتك..."
                  placeholderTextColor="#71858e"
                  style={[styles.input, styles.flexInput]}
                  multiline
                />
                <Pressable onPress={sendMessage} disabled={!draft.trim()} style={styles.sendButton}><Text style={styles.sendText}>إرسال</Text></Pressable>
              </View>
            </>
          )}
          {!!error && <Pressable style={styles.errorToast} onPress={() => setError("")}><Text style={styles.errorToastText}>{error} ×</Text></Pressable>}
        </KeyboardAvoidingView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#080d12" },
  center: { flex: 1, justifyContent: "center", padding: 20 },
  authCard: { maxHeight: "90%", padding: 25, borderRadius: 24, borderWidth: 1, borderColor: "#243b44", backgroundColor: "#0d171f" },
  logo: { width: 62, height: 62, borderRadius: 20, alignSelf: "center", alignItems: "center", justifyContent: "center", backgroundColor: "#25dfcf", marginBottom: 12 },
  logoText: { color: "#05201f", fontSize: 36, fontWeight: "900" },
  brand: { color: "#edf7f8", fontSize: 28, fontWeight: "900", letterSpacing: 5, textAlign: "center" },
  dot: { color: "#25dfcf" },
  muted: { color: "#82949e", textAlign: "center", marginTop: 7, marginBottom: 20 },
  tabs: { flexDirection: "row", backgroundColor: "#091117", padding: 4, borderRadius: 11, marginBottom: 15 },
  tab: { flex: 1, padding: 11, alignItems: "center", borderRadius: 8 },
  tabActive: { backgroundColor: "#1b3038" },
  tabText: { color: "#edf7f8", fontWeight: "700" },
  input: { backgroundColor: "#091219", borderWidth: 1, borderColor: "#263943", borderRadius: 11, paddingHorizontal: 13, paddingVertical: 13, color: "#edf7f8", marginBottom: 11, textAlign: "right" },
  primary: { backgroundColor: "#25dfcf", padding: 14, borderRadius: 11, alignItems: "center", marginTop: 4 },
  primaryText: { color: "#05201f", fontWeight: "800" },
  tiny: { color: "#71858e", fontSize: 11, textAlign: "center", marginTop: 16 },
  error: { color: "#ff8888", marginBottom: 10, textAlign: "right" },
  screen: { flex: 1 },
  header: { height: 58, paddingHorizontal: 15, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderBottomWidth: 1, borderBottomColor: "#1d2b35" },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  smallLogo: { width: 30, height: 30, borderRadius: 10, backgroundColor: "#25dfcf", alignItems: "center", justifyContent: "center" },
  logoTextSmall: { color: "#05201f", fontWeight: "900", fontSize: 18 },
  headerBrand: { color: "#edf7f8", fontWeight: "900", letterSpacing: 2 },
  connection: { color: "#82949e", fontSize: 11 },
  logout: { color: "#25dfcf", fontSize: 12 },
  listScreen: { flex: 1, padding: 16 },
  heading: { color: "#edf7f8", fontSize: 22, fontWeight: "800", marginBottom: 14, textAlign: "right" },
  idCard: { backgroundColor: "#101f27", borderWidth: 1, borderColor: "#1b3940", borderRadius: 13, padding: 14, marginBottom: 14 },
  mutedSmall: { color: "#82949e", fontSize: 11, textAlign: "right" },
  waslId: { color: "#25dfcf", fontWeight: "800", fontSize: 16, marginTop: 5, textAlign: "right" },
  newChat: { flexDirection: "row", gap: 8, alignItems: "center" },
  flexInput: { flex: 1, marginBottom: 0 },
  addButton: { width: 48, height: 48, backgroundColor: "#25dfcf", borderRadius: 11, alignItems: "center", justifyContent: "center" },
  addText: { color: "#05201f", fontSize: 27, fontWeight: "700" },
  sectionTitle: { color: "#edf7f8", fontSize: 17, fontWeight: "700", textAlign: "right", marginTop: 20, marginBottom: 8 },
  safetyToggle: { padding: 12, borderWidth: 1, borderColor: "#24545a", borderRadius: 10, marginTop: 14 },
  safetyPanel: { padding: 12, marginTop: 8, borderRadius: 12, backgroundColor: "#101f27", gap: 8 },
  safetyText: { color: "#25dfcf", fontSize: 12, fontWeight: "700" },
  privacyChoices: { flexDirection: "row", justifyContent: "space-around", paddingVertical: 5 },
  privacySwitch: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  blockedRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 6 },
  conversationList: { paddingBottom: 25 },
  conversation: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: "#17242c" },
  avatar: { width: 42, height: 42, borderRadius: 14, backgroundColor: "#1d5e61", alignItems: "center", justifyContent: "center" },
  avatarText: { color: "#9ffff5", fontWeight: "800", fontSize: 17 },
  conversationBody: { flex: 1, gap: 4 },
  conversationName: { color: "#edf7f8", fontWeight: "700", textAlign: "right" },
  preview: { color: "#82949e", fontSize: 11, textAlign: "right" },
  empty: { color: "#82949e", textAlign: "center", padding: 25, lineHeight: 23 },
  chatHeader: { height: 62, paddingHorizontal: 15, flexDirection: "row", alignItems: "center", gap: 16, borderBottomWidth: 1, borderBottomColor: "#1d2b35" },
  back: { color: "#25dfcf", fontWeight: "700" },
  chatTitle: { flex: 1 },
  messages: { flex: 1 },
  loadOlder: { alignSelf: "center", paddingHorizontal: 16, paddingVertical: 9, marginTop: 8, borderRadius: 10, backgroundColor: "#10252c" },
  messageContent: { padding: 15, gap: 12, flexGrow: 1, justifyContent: "flex-end" },
  messageRow: { flexDirection: "row" },
  mine: { justifyContent: "flex-end" },
  theirs: { justifyContent: "flex-start" },
  bubble: { maxWidth: "85%", padding: 12, borderRadius: 15 },
  mineBubble: { backgroundColor: "#10413f", borderWidth: 1, borderColor: "#17635e" },
  theirBubble: { backgroundColor: "#14232c", borderWidth: 1, borderColor: "#243943" },
  messageText: { color: "#edf7f8", fontSize: 14, lineHeight: 22, textAlign: "right" },
  messageTime: { color: "#88a7a7", fontSize: 9, marginTop: 5, textAlign: "left" },
  composer: { flexDirection: "row", gap: 9, padding: 12, borderTopWidth: 1, borderTopColor: "#1d2b35" },
  attachButton: { width: 44, borderWidth: 1, borderColor: "#28515a", borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: "#10252c" },
  attachmentText: { color: "#8ffff1", fontSize: 12, textAlign: "right", marginVertical: 4 },
  sendButton: { backgroundColor: "#25dfcf", borderRadius: 11, paddingHorizontal: 15, justifyContent: "center" },
  sendText: { color: "#05201f", fontWeight: "800" },
  errorToast: { margin: 10, padding: 10, backgroundColor: "#421f25", borderRadius: 9 },
  errorToastText: { color: "#ffdce0", textAlign: "right", fontSize: 12 }
});
