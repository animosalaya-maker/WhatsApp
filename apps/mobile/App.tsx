import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, AppState, BackHandler, Modal, Pressable, ScrollView, StatusBar, StyleSheet, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Cairo_400Regular, Cairo_600SemiBold, Cairo_700Bold, useFonts } from "@expo-google-fonts/cairo";
import * as SecureStore from "expo-secure-store";
import * as LocalAuthentication from "expo-local-authentication";
import * as SplashScreen from "expo-splash-screen";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { io, Socket } from "socket.io-client";
import { api, errorMessage, isSessionExpired } from "./src/api";
import { API_URL, SOCKET_URL } from "./src/config";
import { LogoStack, Wave } from "./src/components/Logo";
import { Button, Header, IconName, T } from "./src/components/ui";
import { AuthScreen, ChooseUsernameScreen } from "./src/screens/Auth";
import { CallEngine, CallPeer } from "./src/call";
import { CallScreen, CallStrip, IncomingBanner } from "./src/screens/Call";
import { CallsScreen, useCalls } from "./src/screens/Calls";
import { ContactScreen } from "./src/screens/Contact";
import { ReelEditor } from "./src/screens/ReelEditor";
import { PersonReels, ReelsScreen, ReelViewer, Viewing } from "./src/screens/Reels";
import { StatusScreen } from "./src/screens/Status";
import { ChatScreen } from "./src/screens/Chat";
import { ChatsScreen, NewChatSheet } from "./src/screens/Chats";
import { ProfileScreen } from "./src/screens/Profile";
import { MeScreen, SettingsPage, SettingsPages } from "./src/screens/Settings";
import { forgetAccount, getPrefs, loadLast, loadPrefs, saveLast, usePrefs } from "./src/store";
import { Launch, leaveLockScreen, phoneLocked, registerPush, takeLaunch } from "./src/push";
import { Slide } from "./src/components/Motion";
import { colors, fonts } from "./src/theme";
import { ChatPreferences, Conversation, Me, personName, Profile } from "./src/types";

void SplashScreen.preventAutoHideAsync().catch(() => undefined);
const SESSION_KEY = "wasl_session";
type Tab = "chats" | "calls" | "reels" | "status" | "profile";

export default function App() {
  const [fontsLoaded, fontError] = useFonts({ Cairo_400Regular, Cairo_600SemiBold, Cairo_700Bold });
  const loaded = fontsLoaded || !!fontError;
  useEffect(() => { if (loaded) void SplashScreen.hideAsync().catch(() => undefined); }, [loaded]);
  if (!loaded) return null;
  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" backgroundColor={colors.background} />
      <SafeAreaView style={styles.safe}><Wasl /></SafeAreaView>
    </SafeAreaProvider>
  );
}

function Wasl() {
  const [restoring, setRestoring] = useState(true);
  const [token, setToken] = useState("");
  const [me, setMe] = useState<Me | null>(null);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [active, setActive] = useState<Conversation | null>(null);
  const [tab, setTab] = useState<Tab>("chats");
  // Tabs are built when first opened and then stay, so returning to one is instant.
  const [visited, setVisited] = useState<Tab[]>(["chats"]);
  // A page above the tabs; null shows the tabs.
  const [page, setPage] = useState<SettingsPage | null>(null);
  const [typing, setTyping] = useState<string[]>([]);
  // A new number builds the open chat again, after its content was cleared.
  const [chatVersion, setChatVersion] = useState(0);
  const [minimized, setMinimized] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [socket, setSocket] = useState<Socket | null>(null);
  const [ready, setReady] = useState(false);
  const [newChat, setNewChat] = useState(false);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState("");
  const [contact, setContact] = useState(false);
  const [reel, setReel] = useState<Viewing | "new" | null>(null);
  // Raised whenever reels change, so open lists load again.
  const [reelVersion, setReelVersion] = useState(0);
  const reelsChanged = useCallback(() => setReelVersion(value => value + 1), []);
  const closeReel = useCallback(() => setReel(null), []);
  const [engine] = useState(() => new CallEngine());
  const call = useSyncExternalStore(engine.subscribe, engine.getState);
  const secondCall = useSyncExternalStore(engine.subscribe, engine.getOther);
  // Every new call opens on the whole screen, except one that comes in while the app is used.
  const incoming = call?.phase === "incoming";
  useEffect(() => { if (!call) setMinimized(false); }, [call]);
  useEffect(() => { if (incoming && !phoneLocked()) setMinimized(true); }, [incoming]);
  // Opened by pressing a notification: the call or chat it was about.
  const [launch, setLaunch] = useState<Launch>(null);
  useEffect(() => {
    const read = () => { const found = takeLaunch(); if (found) setLaunch(found); engine.opened(); };
    read();
    const subscription = AppState.addEventListener("change", state => { if (state === "active") read(); });
    return () => subscription.remove();
  }, [engine]);
  const opening = !!launch?.call && !call;
  useEffect(() => {
    if (!launch?.call) return;
    if (engine.callId === launch.call) {
      setMinimized(false);
      if (launch.answer) void engine.accept();
      setLaunch(null);
      return;
    }
    // The call ended before the app was ready.
    const timer = setTimeout(() => { setLaunch(null); if (!engine.state) leaveLockScreen(); }, 15_000);
    return () => clearTimeout(timer);
  }, [launch, call, engine]);
  // Nothing but the call may be seen over a locked screen.
  const hadCall = useRef(false);
  useEffect(() => { if (call) hadCall.current = true; else if (hadCall.current) { hadCall.current = false; leaveLockScreen(); } }, [call]);
  const minimize = useCallback(() => { if (!phoneLocked()) setMinimized(true); }, []);
  const activeId = useRef<string | null>(null);
  activeId.current = active?.id ?? null;

  const notify = useCallback((message: string) => setToast(message), []);
  const calls = useCalls(token, socket, ready, tab === "calls" && !page && !active, notify);
  const openTab = useCallback((next: Tab) => { setVisited(list => list.includes(next) ? list : [...list, next]); setTab(next); }, []);
  const ownId = useRef("");
  ownId.current = me?.id ?? "";
  useEffect(() => { if (me) saveLast({ me, conversations }); }, [me, conversations]);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(""), 4500); return () => clearTimeout(timer); }, [toast]);

  const clearSession = useCallback(async () => {
    engine.dispose();
    await SecureStore.deleteItemAsync(SESSION_KEY).catch(() => undefined);
    setToken(""); setVisited(["chats"]); setMe(null); setActive(null); setContact(false); setReel(null); setConversations([]); setTab("chats"); setPage(null); setTyping([]); setError("");
    // After the state above, so nothing is saved again.
    await forgetAccount();
  }, [engine]);

  useEffect(() => { if (token && ready) registerPush(token).catch(error => console.warn("WASL notifications", error)); }, [token, ready]);
  useEffect(() => {
    const found = launch?.chat && conversations.find(item => item.id === launch.chat);
    if (!found) return;
    setLaunch(null); setReel(null); setPage(null); setContact(false);
    activeId.current = found.id; setActive(found);
  }, [launch, conversations]);

  const loadConversations = useCallback(async () => {
    const rows = await api<Conversation[]>("/conversations", token);
    // The open chat is being read, so its count would only flicker.
    setConversations(rows.map(row => row.id === activeId.current ? { ...row, unreadCount: 0 } : row));
  }, [token]);
  const refresh = useCallback(async () => { try { await loadConversations(); } catch (e) { notify(errorMessage(e, "تعذّر تحديث الدردشات")); } }, [loadConversations, notify]);

  useEffect(() => {
    (async () => {
      const [saved, last] = await Promise.all([SecureStore.getItemAsync(SESSION_KEY).catch(() => null), loadLast(), loadPrefs()]);
      if (saved) {
        // Shows the last known chats at once; the server's answer replaces them.
        if (last?.me?.profile) { setMe(last.me); setConversations(last.conversations ?? []); }
        setToken(saved);
      }
      setRestoring(false);
    })().catch(() => setRestoring(false));
  }, []);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const profile = await api<Me>("/me", token);
        if (cancelled) return;
        setMe(profile);
        await loadConversations();
      } catch (e) {
        if (cancelled) return;
        // Only the server can end a session. Being offline must not sign the user out.
        if (isSessionExpired(e)) await clearSession();
        else setError(errorMessage(e, "تعذّر الاتصال"));
      }
    })();
    return () => { cancelled = true; };
  }, [token, attempt, loadConversations, clearSession]);

  useEffect(() => {
    if (!token || !API_URL) return;
    const connection = io(SOCKET_URL, { auth: { token }, transports: ["websocket", "polling"] });
    const reload = () => { loadConversations().catch(() => undefined); };
    connection.on("messaging:ready", () => { setReady(true); reload(); });
    connection.on("disconnect", reason => {
      setReady(false);
      // The server closes the connection when this device is signed out remotely.
      if (reason === "io server disconnect") api("/me", token).then(() => connection.connect()).catch(e => { if (isSessionExpired(e)) void clearSession(); else setTimeout(() => connection.connect(), 5000); });
    });
    connection.on("conversation:activity", reload);
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    const stopped = ({ conversationId }: { conversationId: string }) => { clearTimeout(timers.get(conversationId)); setTyping(list => list.filter(item => item !== conversationId)); };
    connection.on("typing:started", (payload: { conversationId: string; userId: string }) => {
      if (payload.userId === ownId.current) return;
      clearTimeout(timers.get(payload.conversationId));
      timers.set(payload.conversationId, setTimeout(() => stopped(payload), 5000));
      setTyping(list => list.includes(payload.conversationId) ? list : [...list, payload.conversationId]);
    });
    connection.on("typing:stopped", stopped);
    connection.on("message:new", stopped);
    connection.on("message:read_receipt", reload);
    const detach = engine.attach(connection);
    setSocket(connection);
    return () => { timers.forEach(timer => clearTimeout(timer)); detach(); connection.off(); connection.disconnect(); setSocket(null); setReady(false); };
  }, [token, loadConversations, clearSession, engine]);

  const closeChat = useCallback(() => { setActive(null); setContact(false); activeId.current = null; void refresh(); }, [refresh]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      // The call goes on behind the other screens.
      if (engine.state && !minimized) { if (engine.state.phase !== "ended") minimize(); return true; }
      // The reel screens handle it themselves.
      if (reel) return false;
      if (contact) { setContact(false); return true; }
      if (active) { closeChat(); return true; }
      if (page === "reels") { setPage(null); return true; }
      // The other pages go back by themselves.
      if (page) return false;
      if (me && tab !== "chats") { setTab("chats"); return true; }
      return false;
    });
    return () => subscription.remove();
  }, [active, contact, page, tab, me, reel, minimized, minimize, closeChat, engine]);

  async function signedIn(next: string) {
    await SecureStore.setItemAsync(SESSION_KEY, next, { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY });
    setError(""); setToken(next);
  }

  async function logout() {
    // Always clear the local session, even when the API is unreachable.
    await api("/sessions/current", token, { method: "DELETE" }).catch(() => undefined);
    await clearSession();
  }

  function open(item: Conversation) {
    activeId.current = item.id;
    setConversations(current => current.map(row => row.id === item.id ? { ...row, unreadCount: 0 } : row));
    setActive(item);
  }

  async function startChat(username: string) {
    setStarting(true); setStartError("");
    try {
      const created = await api<{ id: string }>("/conversations/direct", token, { method: "POST", body: JSON.stringify({ username }) });
      const rows = await api<Conversation[]>("/conversations", token);
      setConversations(rows); setNewChat(false);
      const found = rows.find(row => row.id === created.id);
      if (found) open(found);
    } catch (e) { setStartError(errorMessage(e, "تعذّر بدء المحادثة")); }
    finally { setStarting(false); }
  }

  async function prefer(item: Conversation, change: ChatPreferences) {
    try {
      const result = await api<Partial<Conversation>>(`/conversations/${item.id}/preferences`, token, { method: "PATCH", body: JSON.stringify(change) });
      setConversations(current => current.map(row => row.id === item.id ? { ...row, ...result } : row));
    } catch (e) { notify(errorMessage(e, "تعذّر حفظ التغيير")); }
  }

  const placeCall = (conversationId: string, peer: CallPeer, video: boolean) => {
    if (!ready) return notify("لا يوجد اتصال بالخادم الآن.");
    setMinimized(false);
    void engine.start(conversationId, peer, video);
  };
  const callActive = (video: boolean) => { if (active) placeCall(active.id, { name: personName(active.peer), username: active.peer?.username, avatarUrl: active.peer?.profile?.avatarUrl }, video); };
  const updateProfile = (profile: Profile) => setMe(current => current && { ...current, profile });
  const showNewChat = () => { setStartError(""); setNewChat(true); };

  if (restoring || (token && !me)) return <Welcome error={error} onRetry={() => { setError(""); setAttempt(value => value + 1); }} onLogout={() => { void logout(); }} />;
  if (!token || !me) return <AuthScreen onSignedIn={signedIn} />;
  // The open chat follows its settings, which can change while it is open.
  const chat = active && { ...active, ...conversations.find(item => item.id === active.id) };
  const inCall = !!call && call.phase !== "ended";
  if (!me.profile.username) return <ChooseUsernameScreen token={token} onProfile={updateProfile} onLogout={() => { void logout(); }} />;

  return (
    <View style={{ flex: 1 }}>
      {call && minimized && !incoming && <CallStrip call={call} onOpen={() => setMinimized(false)} />}
      <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }}>
        {visited.map(key => <View key={key} style={[StyleSheet.absoluteFill, key !== tab && { display: "none" }]}>{
          key === "chats" ? <ChatsScreen me={me} token={token} conversations={conversations} online={ready} typing={typing} onOpen={open} onRefresh={refresh} onPrefer={(item, change) => { void prefer(item, change); }} onNewChat={showNewChat} onNotes={() => { void startChat(me.profile.username!); }} />
            : key === "calls" ? <CallsScreen token={token} calls={calls} conversations={conversations} onCall={({ conversationId, peer }, video) => placeCall(conversationId, { name: personName(peer), username: peer.username, avatarUrl: peer.profile?.avatarUrl }, video)} />
            : key === "reels" ? <ReelsScreen token={token} version={reelVersion} notify={notify} onOpen={setReel} onCreate={() => setReel("new")} />
            : key === "status" ? <StatusScreen me={me} token={token} active={tab === "status"} notify={notify} />
            : <MeScreen me={me} token={token} notify={notify} onOpen={setPage} onLogout={() => { void logout(); }} />
        }</View>)}
      </View>
      <TabBar tab={tab} onTab={openTab} unread={conversations.filter(item => item.unreadCount && !item.archived).length} missed={calls.missed} />
      {page && <Slide key={page}>{
        page === "profile" ? <ProfileScreen me={me} token={token} notify={notify} onProfile={updateProfile} onBack={() => setPage(null)} />
          : page === "reels" ? <View style={{ flex: 1 }}><Header title="مقاطعي" onBack={() => setPage(null)} /><ScrollView><PersonReels waslId={me.waslId} own token={token} version={reelVersion} notify={notify} onOpen={setReel} /></ScrollView></View>
          : <SettingsPages first={page} me={me} token={token} notify={notify} onBack={() => setPage(null)} onDeleted={() => { void clearSession().then(() => notify("تم حذف حسابك.")); }} onChanged={() => { void refresh(); }} />
      }</Slide>}
      {chat && <Slide key={chat.id}><ChatScreen key={chatVersion} me={me} token={token} conversation={chat} socket={socket} ready={ready} inCall={inCall} onBack={closeChat} onProfile={() => { if (chat.peer) setContact(true); }} onCall={callActive} onChanged={() => { void loadConversations().catch(() => undefined); }} notify={notify} /></Slide>}
      {chat?.peer && contact && <Slide><ContactScreen waslId={chat.peer.waslId} conversationId={chat.id} meId={me.id} token={token} notify={notify} onBack={() => setContact(false)} onCall={callActive} onBlocked={closeChat} onChanged={() => { void refresh(); }} onCleared={() => { setChatVersion(value => value + 1); void refresh(); }}
        allLists={[...new Set(conversations.flatMap(item => item.lists ?? []))]} reelVersion={reelVersion} onReel={setReel} /></Slide>}
      {reel === "new" ? <ReelEditor token={token} paused={!!call} notify={notify} onClose={closeReel} onPublished={() => { reelsChanged(); setReel(null); openTab("reels"); }} />
        : reel && <ReelViewer viewing={reel} me={me} token={token} paused={!!call} notify={notify} onClose={closeReel} onChanged={reelsChanged} />}
      <NewChatSheet me={me} open={newChat} busy={starting} error={startError} onClose={() => setNewChat(false)} onStart={username => { void startChat(username); }} />
      </View>
      {call && !minimized && <CallScreen call={call} other={secondCall} engine={engine} token={token} notify={notify} onMinimize={minimize} />}
      {call && incoming && minimized && <IncomingBanner call={call} token={token} onOpen={() => setMinimized(false)} onDecline={() => engine.hangUp()} onAnswer={() => { setMinimized(false); void engine.accept(); }} />}
      {minimized && secondCall?.phase === "incoming" && <IncomingBanner second call={secondCall} token={token} onDecline={() => engine.declineSecond()} onAnswer={() => setMinimized(false)} />}
      {opening && <View style={styles.opening}><LogoStack size={110} /><T style={{ color: colors.muted }}>جارٍ فتح المكالمة…</T><ActivityIndicator color={colors.accent} /></View>}
      <Lock busy={!!call || opening} />
      {!!toast && <Pressable accessibilityLiveRegion="polite" onPress={() => setToast("")} style={[styles.toast, { bottom: active ? 80 : 96 }]}><T style={{ textAlign: "center" }}>{toast}</T></Pressable>}
    </View>
  );
}

/** Covers the app until the phone's owner confirms. A call stays reachable. */
function Lock({ busy }: { busy: boolean }) {
  const { lock } = usePrefs();
  const [locked, setLocked] = useState(() => getPrefs().lock);
  const left = useRef(0);
  const asking = useRef(false);
  const ask = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    try { if ((await LocalAuthentication.authenticateAsync({ promptMessage: "افتح وصل", cancelLabel: "إلغاء" })).success) setLocked(false); } catch { /* the button allows another try */ }
    finally { asking.current = false; }
  }, []);
  useEffect(() => {
    const subscription = AppState.addEventListener("change", state => {
      if (state === "background") left.current = Date.now();
      // Choosing a photo also leaves the app for a moment.
      else if (state === "active" && left.current) { if (getPrefs().lock && Date.now() - left.current > 60_000) setLocked(true); left.current = 0; }
    });
    return () => subscription.remove();
  }, []);
  const show = lock && locked && !busy;
  useEffect(() => { if (show) void ask(); }, [show, ask]);
  if (!show) return null;
  // A window of its own, so it also covers a status or a picker that was open.
  return <Modal visible animationType="none" onRequestClose={() => BackHandler.exitApp()}><View style={styles.lock}><LogoStack size={120} /><T style={{ color: colors.muted }}>وصل مقفل</T><Button title="فتح" icon="finger-print" onPress={() => { void ask(); }} /></View></Modal>;
}

function Welcome({ error, onRetry, onLogout }: { error: string; onRetry: () => void; onLogout: () => void }) {
  const { width } = useWindowDimensions();
  return (
    <View style={styles.welcome}>
      <View style={styles.wave} pointerEvents="none"><Wave width={width} /></View>
      <LogoStack size={150} />
      {error ? <View style={{ alignSelf: "stretch", gap: 10, marginTop: 24 }}>
        <T style={{ textAlign: "center", color: colors.muted }}>{error}</T>
        <Button title="إعادة المحاولة" onPress={onRetry} />
        <Button title="تسجيل الخروج" outline onPress={onLogout} />
      </View> : <>
        <T style={styles.slogan}>{"تواصل أكثر\nبذكاء وأمان"}</T>
        <ActivityIndicator color={colors.accent} style={{ marginTop: 24 }} />
      </>}
    </View>
  );
}

const TABS: { key: Tab; label: string; icon: IconName; selected: IconName }[] = [
  { key: "chats", label: "الدردشات", icon: "chatbubble-ellipses-outline", selected: "chatbubble-ellipses" },
  { key: "calls", label: "المكالمات", icon: "call-outline", selected: "call" },
  { key: "reels", label: "الريلز", icon: "film-outline", selected: "film" },
  { key: "status", label: "الحالة", icon: "aperture-outline", selected: "aperture" },
  { key: "profile", label: "حسابي", icon: "person-outline", selected: "person" },
];

function TabBar({ tab, onTab, unread, missed }: { tab: Tab; onTab: (tab: Tab) => void; unread: number; missed: number }) {
  return (
    <View style={styles.tabs}>
      {TABS.map(({ key, label, icon, selected }) => {
        const on = tab === key;
        const badge = key === "chats" ? unread : key === "calls" ? missed : 0;
        return (
          <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={badge ? `${label}، ${badge} جديدة` : label} onPress={() => onTab(key)} style={styles.tab}>
            <View style={styles.pill}>
              {on && <View style={styles.pillOn} />}
              <Ionicons name={on ? selected : icon} size={22} color={on ? colors.accent : colors.text} />
              {badge > 0 && <View style={[styles.badge, key === "calls" && { backgroundColor: colors.danger }]}><T style={[styles.badgeText, key === "calls" && { color: "#fff" }]}>{badge > 99 ? "99+" : badge}</T></View>}
            </View>
            <T style={{ fontSize: 11, lineHeight: 18, textAlign: "center", color: on ? colors.accent : colors.text, fontFamily: on ? fonts.bold : fonts.regular }}>{label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  welcome: { flex: 1, alignItems: "center", justifyContent: "center", padding: 28 },
  slogan: { fontFamily: fonts.medium, fontSize: 20, lineHeight: 34, textAlign: "center", marginTop: 18 },
  wave: { position: "absolute", bottom: 0, left: 0, right: 0 },
  tabs: { height: 70, flexDirection: "row", alignItems: "center", borderTopWidth: 1, borderTopColor: colors.line, backgroundColor: colors.background },
  tab: { flex: 1, height: "100%", alignItems: "center", justifyContent: "center" },
  pill: { width: 58, height: 31, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  pillOn: { ...StyleSheet.absoluteFillObject, borderRadius: 16, backgroundColor: colors.accentDark },
  badge: { position: "absolute", top: -3, start: 5, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, alignItems: "center", justifyContent: "center", backgroundColor: colors.accent },
  badgeText: { fontSize: 10, lineHeight: 15, fontFamily: fonts.bold, color: colors.onAccent, textAlign: "center" },
  opening: { ...StyleSheet.absoluteFillObject, zIndex: 58, elevation: 58, alignItems: "center", justifyContent: "center", gap: 16, backgroundColor: colors.background },
  lock: { flex: 1, alignItems: "center", justifyContent: "center", gap: 22, backgroundColor: colors.background },
  toast: { zIndex: 60, elevation: 60, position: "absolute", start: 16, end: 16, padding: 12, borderRadius: 14, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.accentDark },
});
