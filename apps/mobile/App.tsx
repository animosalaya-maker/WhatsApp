import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, BackHandler, Pressable, StatusBar, StyleSheet, useWindowDimensions, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Cairo_400Regular, Cairo_600SemiBold, Cairo_700Bold, useFonts } from "@expo-google-fonts/cairo";
import * as SecureStore from "expo-secure-store";
import * as SplashScreen from "expo-splash-screen";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { io, Socket } from "socket.io-client";
import { api, errorMessage, isSessionExpired } from "./src/api";
import { API_URL, SOCKET_URL } from "./src/config";
import { LogoStack, Wave } from "./src/components/Logo";
import { Button, IconName, T } from "./src/components/ui";
import { AuthScreen, ChooseUsernameScreen } from "./src/screens/Auth";
import { CallEngine, CallPeer } from "./src/call";
import { CallScreen } from "./src/screens/Call";
import { CallsScreen } from "./src/screens/Calls";
import { ContactScreen } from "./src/screens/Contact";
import { ReelEditor } from "./src/screens/ReelEditor";
import { ReelsScreen, ReelViewer, Viewing } from "./src/screens/Reels";
import { StatusScreen } from "./src/screens/Status";
import { ChatScreen } from "./src/screens/Chat";
import { ChatsScreen, NewChatSheet } from "./src/screens/Chats";
import { EditProfileScreen, ProfileScreen, SettingsScreen } from "./src/screens/Profile";
import { colors, fonts } from "./src/theme";
import { Conversation, Me, personName, Profile } from "./src/types";

void SplashScreen.preventAutoHideAsync().catch(() => undefined);
const SESSION_KEY = "wasl_session";
type Tab = "chats" | "status" | "reels" | "profile";
type Page = "tabs" | "edit" | "settings" | "calls";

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
  const [page, setPage] = useState<Page>("tabs");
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
  const activeId = useRef<string | null>(null);
  activeId.current = active?.id ?? null;

  const notify = useCallback((message: string) => setToast(message), []);
  useEffect(() => { if (!toast) return; const timer = setTimeout(() => setToast(""), 4500); return () => clearTimeout(timer); }, [toast]);

  const clearSession = useCallback(async () => {
    engine.dispose();
    await SecureStore.deleteItemAsync(SESSION_KEY).catch(() => undefined);
    setToken(""); setMe(null); setActive(null); setContact(false); setReel(null); setConversations([]); setTab("chats"); setPage("tabs"); setError("");
  }, [engine]);

  const loadConversations = useCallback(async () => {
    const rows = await api<Conversation[]>("/conversations", token);
    // The open chat is being read, so its count would only flicker.
    setConversations(rows.map(row => row.id === activeId.current ? { ...row, unreadCount: 0 } : row));
  }, [token]);
  const refresh = useCallback(async () => { try { await loadConversations(); } catch (e) { notify(errorMessage(e, "تعذّر تحديث الدردشات")); } }, [loadConversations, notify]);

  useEffect(() => {
    const started = Date.now();
    SecureStore.getItemAsync(SESSION_KEY).then(saved => { if (saved) setToken(saved); }).catch(() => undefined)
      .finally(() => setTimeout(() => setRestoring(false), Math.max(0, 1200 - (Date.now() - started))));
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
    connection.on("message:read_receipt", reload);
    const detach = engine.attach(connection);
    setSocket(connection);
    return () => { detach(); connection.off(); connection.disconnect(); setSocket(null); setReady(false); };
  }, [token, loadConversations, clearSession, engine]);

  const closeChat = useCallback(() => { setActive(null); setContact(false); activeId.current = null; void refresh(); }, [refresh]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      // The call stays on screen; leaving the app keeps it running.
      if (engine.state) return false;
      // The reel screens handle it themselves.
      if (reel) return false;
      if (contact) { setContact(false); return true; }
      if (active) { closeChat(); return true; }
      if (page !== "tabs") { setPage("tabs"); return true; }
      if (me && tab !== "chats") { setTab("chats"); return true; }
      return false;
    });
    return () => subscription.remove();
  }, [active, contact, page, tab, me, reel, closeChat, engine]);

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

  async function toggleFavorite(item: Conversation) {
    try {
      const result = await api<{ favorite: boolean }>(`/conversations/${item.id}/preferences`, token, { method: "PATCH", body: JSON.stringify({ favorite: !item.favorite }) });
      setConversations(current => current.map(row => row.id === item.id ? { ...row, favorite: result.favorite } : row));
    } catch (e) { notify(errorMessage(e, "تعذّر حفظ المفضلة")); }
  }

  const placeCall = (conversationId: string, peer: CallPeer, video: boolean) => {
    if (!ready) return notify("لا يوجد اتصال بالخادم الآن.");
    void engine.start(conversationId, peer, video);
  };
  const callActive = (video: boolean) => { if (active) placeCall(active.id, { name: personName(active.peer), username: active.peer?.username, avatarUrl: active.peer?.profile?.avatarUrl }, video); };
  const updateProfile = (profile: Profile) => setMe(current => current && { ...current, profile });
  const showNewChat = () => { setStartError(""); setNewChat(true); };

  if (restoring || (token && !me)) return <Welcome error={error} onRetry={() => { setError(""); setAttempt(value => value + 1); }} onLogout={() => { void logout(); }} />;
  if (!token || !me) return <AuthScreen onSignedIn={signedIn} />;
  if (!me.profile.username) return <ChooseUsernameScreen token={token} onProfile={updateProfile} onLogout={() => { void logout(); }} />;

  return (
    <View style={{ flex: 1 }}>
      {active && contact && active.peer ? <ContactScreen waslId={active.peer.waslId} token={token} notify={notify} onBack={() => setContact(false)} onMessage={() => setContact(false)} onCall={callActive} onBlocked={closeChat} reelVersion={reelVersion} onReel={setReel} />
        : active ? <ChatScreen key={active.id} me={me} token={token} conversation={active} socket={socket} ready={ready} inCall={!!call && call.phase !== "ended"} onBack={closeChat} onProfile={() => setContact(true)} onCall={callActive} onChanged={() => { void loadConversations().catch(() => undefined); }} notify={notify} />
        : page === "edit" ? <EditProfileScreen me={me} token={token} onProfile={updateProfile} onBack={() => setPage("tabs")} />
        : page === "settings" ? <SettingsScreen token={token} notify={notify} onBack={() => setPage("tabs")} onLogout={() => { void logout(); }} onChanged={() => { void refresh(); }} />
        : page === "calls" ? <CallsScreen token={token} socket={socket} notify={notify} onBack={() => setPage("tabs")} onCall={(item, video) => placeCall(item.conversationId, { name: personName(item.peer), username: item.peer.username, avatarUrl: item.peer.profile?.avatarUrl }, video)} />
        : <>
          <View style={{ flex: 1 }}>
            {tab === "chats" ? <ChatsScreen me={me} token={token} conversations={conversations} online={ready} onOpen={open} onRefresh={refresh} onFavorite={item => { void toggleFavorite(item); }} onNewChat={showNewChat} onCalls={() => setPage("calls")} />
              : tab === "profile" ? <ProfileScreen me={me} token={token} notify={notify} onProfile={updateProfile} onEdit={() => setPage("edit")} onSettings={() => setPage("settings")} reelVersion={reelVersion} onReel={setReel} />
              : tab === "status" ? <StatusScreen me={me} token={token} notify={notify} /> : <ReelsScreen token={token} version={reelVersion} notify={notify} onOpen={setReel} onCreate={() => setReel("new")} />}
          </View>
          <TabBar tab={tab} onTab={setTab} onAdd={tab === "reels" ? () => setReel("new") : showNewChat} />
        </>}
      {reel === "new" ? <ReelEditor token={token} paused={!!call} notify={notify} onClose={closeReel} onPublished={() => { reelsChanged(); setReel(null); setTab("reels"); }} />
        : reel && <ReelViewer viewing={reel} me={me} token={token} paused={!!call} notify={notify} onClose={closeReel} onChanged={reelsChanged} />}
      <NewChatSheet me={me} open={newChat} busy={starting} error={startError} onClose={() => setNewChat(false)} onStart={username => { void startChat(username); }} />
      {call && <CallScreen call={call} engine={engine} token={token} notify={notify} />}
      {!!toast && <Pressable accessibilityLiveRegion="polite" onPress={() => setToast("")} style={[styles.toast, { bottom: active ? 80 : 92 }]}><T style={{ textAlign: "center" }}>{toast}</T></Pressable>}
    </View>
  );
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
  { key: "status", label: "الحالة", icon: "aperture-outline", selected: "aperture" },
  { key: "reels", label: "الريلز", icon: "film-outline", selected: "film" },
  { key: "profile", label: "حسابي", icon: "person-outline", selected: "person" },
];

function TabBar({ tab, onTab, onAdd }: { tab: Tab; onTab: (tab: Tab) => void; onAdd: () => void }) {
  const item = ({ key, label, icon, selected }: (typeof TABS)[number]) => (
    <Pressable key={key} accessibilityRole="tab" accessibilityState={{ selected: tab === key }} onPress={() => onTab(key)} style={styles.tab}>
      <Ionicons name={tab === key ? selected : icon} size={23} color={tab === key ? colors.accent : colors.text} />
      <T style={{ fontSize: 11, lineHeight: 18, textAlign: "center", color: tab === key ? colors.accent : colors.text }}>{label}</T>
    </Pressable>
  );
  return (
    <View style={styles.tabs}>
      {TABS.slice(0, 2).map(item)}
      <Pressable accessibilityRole="button" accessibilityLabel={tab === "reels" ? "إنشاء ريلز" : "محادثة جديدة"} onPress={onAdd} style={({ pressed }) => [styles.add, pressed && { opacity: 0.7 }]}><Ionicons name="add" size={29} color={colors.onAccent} /></Pressable>
      {TABS.slice(2).map(item)}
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
  add: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center", marginHorizontal: 6 },
  toast: { zIndex: 60, elevation: 60, position: "absolute", start: 16, end: 16, padding: 12, borderRadius: 14, backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.accentDark },
});
