import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, BackHandler, FlatList, Image, KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Audio, ResizeMode, Video } from "expo-av";
import * as FileSystem from "expo-file-system";
import { LinearGradient } from "expo-linear-gradient";
import * as Sharing from "expo-sharing";
import { api, errorMessage } from "../api";
import { Avatar, Button, Chip, Header, IconButton, IconName, mediaSource, T, Verified } from "../components/ui";
import { calendarDate, timeAgo } from "../format";
import { authorName, count, Feed, Reel, ReelComment, ReelPage, ReelStats } from "../reels";
import { colors, fonts, shared } from "../theme";
import { handle, Me } from "../types";

export type Viewing = { items: Reel[]; index: number; source: string; hasMore: boolean };
type Open = (viewing: Viewing) => void;

const FEEDS: { key: Feed; title: string; empty: string }[] = [
  { key: "all", title: "الكل", empty: "لا توجد ريلز بعد. كن أول من ينشر!" },
  { key: "following", title: "متابعة", empty: "تابع أشخاصاً لتظهر مقاطعهم هنا." },
  { key: "trending", title: "رائج", empty: "لا توجد مقاطع رائجة الآن." },
  { key: "saved", title: "المحفوظة", empty: "المقاطع التي تحفظها تظهر هنا." },
];
const pagePath = (source: string, page: number) => `${source}${source.includes("?") ? "&" : "?"}page=${page}`;
const merge = (current: Reel[], more: Reel[]) => { const known = new Set(current.map(item => item.id)); return [...current, ...more.filter(item => !known.has(item.id))]; };
const when = (value: string) => (Date.now() - new Date(value).getTime() < 86_400_000 ? timeAgo(value) : calendarDate(value));

/** Loads a list of reels page by page. */
function useReels(source: string, token: string, version: number, notify: (message: string) => void) {
  const [state, setState] = useState<{ source: string; items: Reel[]; page: number; hasMore: boolean; stats?: ReelStats } | null>(null);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);
  const wanted = useRef(source);
  wanted.current = source;
  const load = useCallback(async (page: number) => {
    busy.current = true; setFailed(false);
    try {
      const result = await api<ReelPage & { stats?: ReelStats }>(pagePath(source, page), token);
      if (wanted.current !== source) return;
      setState(current => ({ source, page, hasMore: result.hasMore, stats: result.stats ?? current?.stats, items: page && current?.source === source ? merge(current.items, result.items) : result.items }));
    } catch (e) { if (wanted.current === source) { setFailed(true); notify(errorMessage(e, "تعذّر تحميل الريلز")); } }
    finally { busy.current = false; }
  }, [source, token, notify]);
  useEffect(() => { void load(0); }, [load, version]);
  const current = state?.source === source ? state : null;
  return { ...current, items: current?.items, failed, reload: () => load(0), more: () => { if (current?.hasMore && !busy.current) void load(current.page + 1); } };
}

export function ReelsScreen({ token, version, notify, onOpen, onCreate }: { token: string; version: number; notify: (message: string) => void; onOpen: Open; onCreate: () => void }) {
  const [feed, setFeed] = useState<Feed>("all");
  const [refreshing, setRefreshing] = useState(false);
  const source = `/reels?feed=${feed}`;
  const list = useReels(source, token, version, notify);
  return (
    <View style={{ flex: 1 }}>
      <Header title="ريلز WASL"><IconButton name="add-circle-outline" label="إنشاء ريلز" color={colors.accent} size={27} onPress={onCreate} /></Header>
      <View><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 14, paddingBottom: 12 }}>
        {FEEDS.map(item => <Chip key={item.key} title={item.title} active={feed === item.key} onPress={() => setFeed(item.key)} />)}
      </ScrollView></View>
      {!list.items ? <View style={styles.center}>{list.failed ? <Button title="إعادة المحاولة" outline onPress={() => { void list.reload(); }} /> : <ActivityIndicator color={colors.accent} />}</View> : (
        <FlatList
          data={list.items} keyExtractor={item => item.id} numColumns={2}
          columnWrapperStyle={{ gap: 10 }} contentContainerStyle={{ gap: 10, paddingHorizontal: 14, paddingBottom: 24, flexGrow: 1 }}
          onEndReached={list.more} onEndReachedThreshold={0.6}
          refreshControl={<RefreshControl refreshing={refreshing} colors={[colors.accent]} tintColor={colors.accent} progressBackgroundColor={colors.raised} onRefresh={async () => { setRefreshing(true); await list.reload(); setRefreshing(false); }} />}
          ListEmptyComponent={<View style={styles.center}><Ionicons name="film-outline" size={56} color={colors.accent} /><T style={styles.empty}>{FEEDS.find(item => item.key === feed)!.empty}</T><Button title="إنشاء ريلز" icon="add" onPress={onCreate} /></View>}
          renderItem={({ item, index }) => <Tile reel={item} token={token} onPress={() => onOpen({ items: list.items!, index, source, hasMore: !!list.hasMore })} />}
        />
      )}
    </View>
  );
}

function Tile({ reel, token, onPress, small }: { reel: Reel; token: string; onPress: () => void; small?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`تشغيل مقطع ${authorName(reel.author)}`} onPress={onPress} style={({ pressed }) => [small ? styles.tileSmall : styles.tile, pressed && { opacity: 0.7 }]}>
      <Image source={mediaSource(reel.coverUrl, token)} style={StyleSheet.absoluteFill} />
      <LinearGradient colors={["transparent", "rgba(3,7,9,0.75)"]} style={styles.shade} />
      {reel.hidden && <Ionicons name="eye-off" size={18} color={colors.danger} style={{ position: "absolute", top: 8, end: 8 }} />}
      <View style={styles.views}><Ionicons name="play" size={small ? 12 : 15} color={colors.text} /><T style={{ fontFamily: fonts.bold, fontSize: small ? 11 : 13 }}>{count(reel.views)}</T></View>
    </Pressable>
  );
}

/** Numbers, follow button and reels of one person, for the profile screens. */
export function PersonReels({ waslId, own, token, version, notify, onOpen }: { waslId: string; own?: boolean; token: string; version: number; notify: (message: string) => void; onOpen: Open }) {
  const source = `/reels/by/${waslId}`;
  const list = useReels(source, token, version, notify);
  const [following, setFollowing] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const stats = list.stats;
  if (!list.items || !stats) return list.failed ? null : <ActivityIndicator color={colors.accent} style={{ padding: 20 }} />;
  const followed = following ?? stats.followedByMe;
  const followers = stats.followers + (following === null || following === stats.followedByMe ? 0 : following ? 1 : -1);
  async function toggle() {
    setBusy(true);
    try { await api(`/people/${waslId}/follow`, token, { method: followed ? "DELETE" : "PUT" }); setFollowing(!followed); } catch (e) { notify(errorMessage(e, "تعذّرت المتابعة")); }
    finally { setBusy(false); }
  }
  return (
    <View style={{ gap: 14 }}>
      <View style={styles.stats}>{([["الريلز", stats.reels], ["متابِع", followers], ["يتابع", stats.following]] as const).map(([label, value]) => <View key={label} style={{ alignItems: "center", flex: 1 }}><T style={{ fontFamily: fonts.bold, fontSize: 18 }}>{count(value)}</T><T style={{ color: colors.muted, fontSize: 12 }}>{label}</T></View>)}</View>
      {!own && <View style={{ paddingHorizontal: 16 }}><Button title={followed ? "إلغاء المتابعة" : "متابعة"} outline={followed} busy={busy} onPress={() => { void toggle(); }} /></View>}
      {!!list.items.length && <View style={styles.mosaic}>{list.items.map((item, index) => <Tile key={item.id} small reel={item} token={token} onPress={() => onOpen({ items: list.items!, index, source, hasMore: !!list.hasMore })} />)}</View>}
      {list.hasMore && <Pressable onPress={list.more}><T style={{ color: colors.accent, textAlign: "center", padding: 8 }}>عرض المزيد</T></Pressable>}
    </View>
  );
}

export function ReelViewer({ viewing, me, token, paused, notify, onClose, onChanged }: { viewing: Viewing; me: Me; token: string; paused: boolean; notify: (message: string) => void; onClose: () => void; onChanged: () => void }) {
  const [items, setItems] = useState(viewing.items);
  const [active, setActive] = useState(viewing.index);
  const [height, setHeight] = useState(0);
  const [stopped, setStopped] = useState(false);
  const [talking, setTalking] = useState<Reel | null>(null);
  const [menu, setMenu] = useState<Reel | null>(null);
  const paging = useRef({ page: Math.floor((viewing.items.length - 1) / 20), hasMore: viewing.hasMore, busy: false });
  const changed = useRef(false);
  const current = items[active];

  const close = useCallback(() => { if (changed.current) onChanged(); onClose(); }, [onChanged, onClose]);
  useEffect(() => { const subscription = BackHandler.addEventListener("hardwareBackPress", () => { close(); return true; }); return () => subscription.remove(); }, [close]);
  useEffect(() => { void Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true }).catch(() => undefined); }, []);
  useEffect(() => { setStopped(false); }, [active]);
  useEffect(() => {
    if (!current || current.mine) return;
    // A glance while scrolling past is not a view.
    const timer = setTimeout(() => { api(`/reels/${current.id}/view`, token, { method: "POST" }).then(() => { changed.current = true; }).catch(() => undefined); }, 2000);
    return () => clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id, token]);

  const patch = (id: string, change: Partial<Reel>) => { changed.current = true; setItems(list => list.map(item => item.id === id ? { ...item, ...change } : item)); };
  const drop = (id: string) => {
    changed.current = true;
    const rest = items.filter(item => item.id !== id);
    if (!rest.length) return close();
    setItems(rest); setActive(index => Math.min(index, rest.length - 1));
  };
  async function more() {
    const state = paging.current;
    if (!state.hasMore || state.busy) return;
    state.busy = true;
    try { const result = await api<ReelPage>(pagePath(viewing.source, state.page + 1), token); state.page += 1; state.hasMore = result.hasMore; setItems(list => merge(list, result.items)); } catch { /* tried again at the next scroll */ }
    finally { state.busy = false; }
  }
  async function like(reel: Reel, on = !reel.liked) {
    if (on === reel.liked) return;
    patch(reel.id, { liked: on, likes: reel.likes + (on ? 1 : -1) });
    try { patch(reel.id, await api<{ liked: boolean; likes: number }>(`/reels/${reel.id}/like`, token, { method: on ? "PUT" : "DELETE" })); } catch (e) { patch(reel.id, { liked: reel.liked, likes: reel.likes }); notify(errorMessage(e, "تعذّر الإعجاب")); }
  }
  async function save(reel: Reel) {
    patch(reel.id, { saved: !reel.saved });
    try { await api(`/reels/${reel.id}/save`, token, { method: reel.saved ? "DELETE" : "PUT" }); } catch (e) { patch(reel.id, { saved: reel.saved }); notify(errorMessage(e, "تعذّر الحفظ")); }
  }
  async function follow(reel: Reel) {
    const mark = (following: boolean) => { changed.current = true; setItems(list => list.map(item => item.author.waslId === reel.author.waslId ? { ...item, author: { ...item.author, following } } : item)); };
    mark(true);
    try { await api(`/people/${reel.author.waslId}/follow`, token, { method: "PUT" }); } catch (e) { mark(false); notify(errorMessage(e, "تعذّرت المتابعة")); }
  }
  async function share(reel: Reel) {
    try {
      const source = mediaSource(reel.videoUrl, token);
      notify("جارٍ تجهيز المقطع…");
      const file = await FileSystem.downloadAsync(source.uri, `${FileSystem.cacheDirectory}wasl-${reel.id}.mp4`, { headers: source.headers });
      if (file.status !== 200) throw new Error();
      await Sharing.shareAsync(file.uri, { mimeType: "video/mp4", dialogTitle: "مشاركة الريلز" });
    } catch { notify("تعذّرت مشاركة المقطع."); }
  }
  function remove(reel: Reel) {
    Alert.alert("حذف الريلز؟", "سيُحذف نهائياً مع الإعجابات والتعليقات.", [{ text: "إلغاء", style: "cancel" }, { text: "حذف", style: "destructive", onPress: async () => {
      try { await api(`/reels/${reel.id}`, token, { method: "DELETE" }); drop(reel.id); } catch (e) { notify(errorMessage(e, "تعذّر حذف الريلز")); }
    } }]);
  }
  async function report(reel: Reel, reason: string) {
    try { await api(`/reels/${reel.id}/report`, token, { method: "POST", body: JSON.stringify({ reason }) }); drop(reel.id); notify("شكراً، وصل البلاغ ولن يظهر لك المقطع."); } catch (e) { notify(errorMessage(e, "تعذّر إرسال البلاغ")); }
  }

  return (
    <View style={styles.viewer} onLayout={event => setHeight(event.nativeEvent.layout.height)}>
      {height > 0 && <FlatList
        data={items} keyExtractor={item => item.id} pagingEnabled showsVerticalScrollIndicator={false} windowSize={3} initialNumToRender={1} maxToRenderPerBatch={2}
        getItemLayout={(_, index) => ({ length: height, offset: height * index, index })} initialScrollIndex={active}
        onMomentumScrollEnd={event => setActive(Math.max(0, Math.min(items.length - 1, Math.round(event.nativeEvent.contentOffset.y / height))))}
        onEndReached={() => { void more(); }} onEndReachedThreshold={2} extraData={`${active}-${stopped}-${paused}`}
        renderItem={({ item, index }) => (
          <Page reel={item} token={token} height={height} near={Math.abs(index - active) <= 1} playing={index === active && !stopped && !paused && !talking && !menu} stopped={index === active && stopped}
            onToggle={() => setStopped(value => !value)} onLike={on => { void like(item, on); }} onSave={() => { void save(item); }} onFollow={() => { void follow(item); }}
            onShare={() => { void share(item); }} onComments={() => setTalking(item)} onMenu={() => setMenu(item)} />
        )}
      />}
      <View style={styles.back}><IconButton name="arrow-forward" label="رجوع" onPress={close} /></View>
      {talking && <Comments reel={talking} me={me} token={token} notify={notify} onClose={() => setTalking(null)} onCount={step => { const reel = items.find(item => item.id === talking.id); if (reel) patch(reel.id, { comments: Math.max(0, reel.comments + step) }); }} />}
      <Modal visible={!!menu} transparent animationType="fade" onRequestClose={() => setMenu(null)}>
        <Pressable accessibilityLabel="إغلاق" style={styles.scrim} onPress={() => setMenu(null)}><View style={styles.menu}>
          {menu?.mine ? <Button title="حذف الريلز" danger outline icon="trash-outline" onPress={() => { const reel = menu; setMenu(null); remove(reel); }} />
            : menu && [["SPAM", "محتوى مزعج أو احتيال"], ["SEXUAL", "محتوى غير لائق"], ["VIOLENCE", "عنف أو كراهية"], ["OTHER", "سبب آخر"]].map(([reason, title]) => <Button key={reason} title={`إبلاغ: ${title}`} danger outline onPress={() => { const reel = menu; setMenu(null); void report(reel, reason); }} />)}
          <Button title="إلغاء" outline onPress={() => setMenu(null)} />
        </View></Pressable>
      </Modal>
    </View>
  );
}

function Page({ reel, token, height, near, playing, stopped, onToggle, onLike, onSave, onFollow, onShare, onComments, onMenu }: {
  reel: Reel; token: string; height: number; near: boolean; playing: boolean; stopped: boolean;
  onToggle: () => void; onLike: (on?: boolean) => void; onSave: () => void; onFollow: () => void; onShare: () => void; onComments: () => void; onMenu: () => void;
}) {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const lastTap = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => { if (!near) { setReady(false); setFailed(false); } }, [near]);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  // Two quick taps like the reel; one pauses it.
  const tap = () => {
    if (Date.now() - lastTap.current < 280) { if (timer.current) clearTimeout(timer.current); lastTap.current = 0; onLike(true); return; }
    lastTap.current = Date.now();
    timer.current = setTimeout(onToggle, 290);
  };
  return (
    <View style={{ height, backgroundColor: "#000" }}>
      {near && !failed && <Video source={mediaSource(reel.videoUrl, token)} style={StyleSheet.absoluteFill} resizeMode={ResizeMode.CONTAIN} shouldPlay={playing} isLooping onReadyForDisplay={() => setReady(true)} onError={() => setFailed(true)} />}
      {!ready && <Image source={mediaSource(reel.coverUrl, token)} resizeMode="contain" style={StyleSheet.absoluteFill} />}
      <Pressable accessibilityRole="button" accessibilityLabel={stopped ? "تشغيل" : "إيقاف مؤقت"} onPress={tap} style={[StyleSheet.absoluteFill, styles.center]}>
        {failed ? <><Ionicons name="cloud-offline-outline" size={44} color={colors.text} /><T>تعذّر تشغيل المقطع.</T><Pressable onPress={() => setFailed(false)}><T style={{ color: colors.accent, padding: 10 }}>إعادة المحاولة</T></Pressable></>
          : stopped ? <View style={styles.play}><Ionicons name="play" size={40} color={colors.text} /></View> : near && !ready ? <ActivityIndicator color={colors.accent} size="large" /> : null}
      </Pressable>
      <LinearGradient pointerEvents="none" colors={["transparent", "rgba(0,0,0,0.75)"]} style={styles.bottomShade} />
      <View style={styles.actions}>
        <View style={{ marginBottom: 12 }}>
          <View style={styles.author}><Avatar name={authorName(reel.author)} path={reel.author.avatarUrl} token={token} size={46} /></View>
          {!reel.mine && !reel.author.following && <Pressable accessibilityRole="button" accessibilityLabel="متابعة" hitSlop={8} onPress={onFollow} style={styles.plus}><Ionicons name="add" size={16} color="#fff" /></Pressable>}
        </View>
        <Act icon={reel.liked ? "heart" : "heart-outline"} label={reel.liked ? "إلغاء الإعجاب" : "إعجاب"} color={reel.liked ? colors.danger : undefined} text={count(reel.likes)} onPress={() => onLike()} />
        <Act icon="chatbubble-ellipses" label="التعليقات" text={count(reel.comments)} onPress={onComments} />
        <Act icon="arrow-redo" label="مشاركة" onPress={onShare} />
        <Act icon={reel.saved ? "bookmark" : "bookmark-outline"} label={reel.saved ? "إلغاء الحفظ" : "حفظ"} color={reel.saved ? colors.accent : undefined} onPress={onSave} />
        <Act icon="ellipsis-horizontal" label="المزيد" onPress={onMenu} />
      </View>
      <View style={styles.info} pointerEvents="box-none">
        <T style={{ fontFamily: fonts.bold, fontSize: 16 }}>{reel.author.username ? handle(reel.author.username) : authorName(reel.author)} {reel.author.verified && <Verified size={15} />}<T style={{ fontSize: 12, color: "#c8d3d6" }}> · {when(reel.createdAt)}</T></T>
        {!!reel.caption && <Pressable onPress={() => setOpen(value => !value)}><T numberOfLines={open ? 12 : 2} style={{ lineHeight: 24 }}>{reel.caption.split(/(#[\p{L}\p{N}_]+)/u).map((part, index) => part.startsWith("#") ? <T key={index} style={{ color: colors.accent }}>{part}</T> : part)}</T></Pressable>}
        {reel.hidden && <T style={{ color: colors.danger, fontSize: 12 }}>هذا المقطع مخفي عن الآخرين بسبب بلاغات.</T>}
      </View>
    </View>
  );
}

function Act({ icon, label, text, color = colors.text, onPress }: { icon: IconName; label: string; text?: string; color?: string; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} hitSlop={6} onPress={onPress} style={({ pressed }) => [{ alignItems: "center", minHeight: 44, justifyContent: "center" }, pressed && { opacity: 0.6 }]}><Ionicons name={icon} size={31} color={color} style={styles.glyph} />{!!text && <T style={{ fontSize: 12, lineHeight: 18, fontFamily: fonts.bold }}>{text}</T>}</Pressable>;
}

function Comments({ reel, me, token, notify, onClose, onCount }: { reel: Reel; me: Me; token: string; notify: (message: string) => void; onClose: () => void; onCount: (step: number) => void }) {
  const [items, setItems] = useState<ReelComment[] | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const paging = useRef({ page: 0, hasMore: false, busy: false });
  const load = useCallback(async (page: number) => {
    if (paging.current.busy) return;
    paging.current.busy = true;
    try {
      const result = await api<{ items: ReelComment[]; hasMore: boolean }>(`/reels/${reel.id}/comments?page=${page}`, token);
      paging.current = { page, hasMore: result.hasMore, busy: false };
      setItems(current => { const known = new Set(page ? current?.map(item => item.id) : []); return [...(page ? current ?? [] : []), ...result.items.filter(item => !known.has(item.id))]; });
    } catch (e) { paging.current.busy = false; setItems(current => current ?? []); notify(errorMessage(e, "تعذّر تحميل التعليقات")); }
  }, [reel.id, token, notify]);
  useEffect(() => { void load(0); }, [load]);
  async function send() {
    const body = draft.trim();
    if (!body || busy) return;
    setBusy(true);
    try { const added = await api<ReelComment>(`/reels/${reel.id}/comments`, token, { method: "POST", body: JSON.stringify({ body }) }); setItems(current => [added, ...(current ?? [])]); setDraft(""); onCount(1); } catch (e) { notify(errorMessage(e, "تعذّر إرسال التعليق")); }
    finally { setBusy(false); }
  }
  const remove = (comment: ReelComment) => Alert.alert("حذف التعليق؟", undefined, [{ text: "إلغاء", style: "cancel" }, { text: "حذف", style: "destructive", onPress: async () => {
    try { await api(`/reels/${reel.id}/comments/${comment.id}`, token, { method: "DELETE" }); setItems(current => current?.filter(item => item.id !== comment.id) ?? null); onCount(-1); } catch (e) { notify(errorMessage(e, "تعذّر حذف التعليق")); }
  } }]);
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1, justifyContent: "flex-end" }} behavior={Platform.OS === "ios" ? "padding" : "height"}>
        <Pressable accessibilityLabel="إغلاق" style={{ flex: 1, minHeight: 60 }} onPress={onClose} />
        <View style={styles.sheet}>
          <Header title="التعليقات"><IconButton name="close" label="إغلاق التعليقات" onPress={onClose} /></Header>
          {!items ? <ActivityIndicator color={colors.accent} style={{ flex: 1 }} /> : <FlatList data={items} keyExtractor={item => item.id} keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 14, gap: 14, flexGrow: 1 }}
            onEndReached={() => { if (paging.current.hasMore) void load(paging.current.page + 1); }}
            ListEmptyComponent={<View style={styles.center}><T style={{ color: colors.muted }}>لا توجد تعليقات. اكتب أول تعليق.</T></View>}
            renderItem={({ item }) => <View style={{ flexDirection: "row", gap: 10 }}>
              <Avatar name={authorName(item.author)} path={item.author.avatarUrl} token={token} size={38} />
              <View style={{ flex: 1 }}><T style={{ fontFamily: fonts.bold, fontSize: 13 }}>{authorName(item.author)} <T style={{ color: colors.muted, fontSize: 11 }}> {when(item.createdAt)}</T></T><T selectable style={{ lineHeight: 23 }}>{item.body}</T></View>
              {item.canDelete && <IconButton name="trash-outline" label="حذف التعليق" size={17} color={colors.muted} onPress={() => remove(item)} />}
            </View>} />}
          <View style={[shared.row, { gap: 8, padding: 10, borderTopWidth: 1, borderTopColor: colors.line }]}>
            <Avatar name={me.profile.displayName} path={me.profile.avatarUrl} token={token} size={36} />
            <TextInput accessibilityLabel="اكتب تعليقاً" value={draft} onChangeText={setDraft} maxLength={500} multiline placeholder="اكتب تعليقاً…" placeholderTextColor={colors.muted} style={[shared.input, { flex: 1, minHeight: 44, maxHeight: 100 }]} />
            {busy ? <ActivityIndicator color={colors.accent} style={{ width: 44 }} /> : <IconButton name="send" label="إرسال التعليق" color={colors.accent} disabled={!draft.trim()} style={{ transform: [{ scaleX: -1 }] }} onPress={() => { void send(); }} />}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 12, padding: 24 },
  empty: { color: colors.muted, textAlign: "center" },
  tile: { flex: 1, maxWidth: "48.6%", aspectRatio: 0.72, borderRadius: 16, overflow: "hidden", backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line },
  tileSmall: { width: "32.4%", aspectRatio: 0.7, borderRadius: 10, overflow: "hidden", backgroundColor: colors.raised },
  mosaic: { flexDirection: "row", flexWrap: "wrap", gap: 5, paddingHorizontal: 12 },
  stats: { flexDirection: "row", paddingHorizontal: 24 },
  shade: { position: "absolute", bottom: 0, left: 0, right: 0, height: 64 },
  views: { position: "absolute", bottom: 6, left: 10, flexDirection: "row", alignItems: "center", gap: 4 },
  viewer: { ...StyleSheet.absoluteFillObject, backgroundColor: "#000", zIndex: 20, elevation: 20 },
  back: { position: "absolute", top: 8, start: 6, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.35)" },
  play: { width: 82, height: 82, borderRadius: 41, paddingStart: 5, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.5)" },
  bottomShade: { position: "absolute", bottom: 0, left: 0, right: 0, height: 230 },
  actions: { position: "absolute", bottom: 26, end: 10, alignItems: "center", gap: 12 },
  author: { borderRadius: 26, borderWidth: 2, borderColor: colors.text },
  plus: { position: "absolute", bottom: -9, alignSelf: "center", width: 22, height: 22, borderRadius: 11, backgroundColor: colors.danger, alignItems: "center", justifyContent: "center" },
  glyph: { textShadowColor: "rgba(0,0,0,0.6)", textShadowRadius: 6 },
  info: { position: "absolute", bottom: 22, start: 16, end: 78, gap: 6 },
  scrim: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.55)" },
  menu: { margin: 14, padding: 14, gap: 10, ...shared.card },
  sheet: { height: "66%", borderTopStartRadius: 22, borderTopEndRadius: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
});
