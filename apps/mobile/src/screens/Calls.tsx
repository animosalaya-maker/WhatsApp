import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Modal, Pressable, RefreshControl, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Socket } from "socket.io-client";
import { api, errorMessage } from "../api";
import { Skeleton } from "../components/Motion";
import { Avatar, Button, Chip, Fab, Header, IconButton, Name, T } from "../components/ui";
import { duration, listTime } from "../format";
import { setPrefs, usePrefs } from "../store";
import { colors, fonts, shared } from "../theme";
import { CallRecord, cleanUsername, Conversation, peerName, personName } from "../types";

export const isMissed = (item: CallRecord) => !item.outgoing && item.outcome !== "ANSWERED" && item.outcome !== "DECLINED";
const describe = (item: CallRecord) => item.outcome === "ANSWERED"
  ? `${item.outgoing ? "صادرة" : "واردة"}${item.durationMs !== null ? ` · ${duration(item.durationMs)}` : ""}`
  : item.outgoing ? (item.outcome === "DECLINED" ? "تم رفضها" : item.outcome === "CANCELLED" ? "أُلغيت" : "لم يتم الرد") : item.outcome === "DECLINED" ? "رفضتها" : "فائتة";

/** The history, kept for the whole app so the tab can show how many calls were missed. */
export function useCalls(token: string, socket: Socket | null, ready: boolean, visible: boolean, notify: (message: string) => void) {
  const [rows, setRows] = useState<CallRecord[] | null>(null);
  const [failed, setFailed] = useState(false);
  const { callsSeenAt } = usePrefs();
  const shown = useRef(visible);
  shown.current = visible;
  const load = useCallback(async () => {
    if (!token) return;
    setFailed(false);
    try { setRows(await api<CallRecord[]>("/calls", token)); } catch (e) { setFailed(true); if (shown.current) notify(errorMessage(e, "تعذّر تحميل المكالمات")); }
  }, [token, notify]);
  useEffect(() => { if (!token) setRows(null); }, [token]);
  useEffect(() => {
    if (!ready) return;
    void load();
    const refresh = () => { void load(); };
    socket?.on("call:history", refresh);
    return () => { socket?.off("call:history", refresh); };
  }, [load, socket, ready]);
  const newest = rows?.[0]?.createdAt;
  useEffect(() => { if (visible && newest && newest > callsSeenAt) setPrefs({ callsSeenAt: newest }); }, [visible, newest, callsSeenAt]);
  return { rows, failed, load, missed: rows?.filter(item => isMissed(item) && item.createdAt > callsSeenAt).length ?? 0 };
}

/** Calls with the same person in a row become one line with a number. */
const grouped = (rows: CallRecord[]) => rows.reduce<{ item: CallRecord; times: number }[]>((list, item) => {
  const last = list[list.length - 1];
  if (last && last.item.peer.waslId === item.peer.waslId && last.item.outgoing === item.outgoing && isMissed(last.item) === isMissed(item) && listTime(last.item.createdAt).includes(":") === listTime(item.createdAt).includes(":")) last.times += 1;
  else list.push({ item, times: 1 });
  return list;
}, []);

export type CallTarget = { conversationId: string; peer: CallRecord["peer"] };

export function CallsScreen({ token, calls, conversations, onCall }: { token: string; calls: ReturnType<typeof useCalls>; conversations: Conversation[]; onCall: (target: CallTarget, video: boolean) => void }) {
  const [filter, setFilter] = useState<"all" | "missed">("all");
  const [picking, setPicking] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const rows = useMemo(() => calls.rows && grouped(filter === "missed" ? calls.rows.filter(isMissed) : calls.rows), [calls.rows, filter]);
  return (
    <View style={{ flex: 1 }}>
      <Header title="المكالمات" />
      <View style={styles.filters}>
        <Chip title="الكل" active={filter === "all"} onPress={() => setFilter("all")} />
        <Chip title="الفائتة" active={filter === "missed"} onPress={() => setFilter("missed")} />
      </View>
      {!rows ? (calls.failed ? <View style={styles.center}><Button title="إعادة المحاولة" outline onPress={() => { void calls.load(); }} /></View> : <Skeleton />) : (
        <FlatList data={rows} keyExtractor={row => row.item.id} contentContainerStyle={{ flexGrow: 1, paddingBottom: 90 }}
          refreshControl={<RefreshControl refreshing={refreshing} colors={[colors.accent]} tintColor={colors.accent} progressBackgroundColor={colors.raised} onRefresh={async () => { setRefreshing(true); await calls.load(); setRefreshing(false); }} />}
          ListEmptyComponent={<View style={styles.center}><Ionicons name="call-outline" size={54} color={colors.accent} /><T style={{ color: colors.muted }}>{filter === "missed" ? "لا توجد مكالمات فائتة." : "لا توجد مكالمات بعد."}</T></View>}
          renderItem={({ item: { item, times } }) => {
            const missed = isMissed(item);
            const name = `${personName(item.peer)}${times > 1 ? ` (${times})` : ""}`;
            return (
              <View style={styles.row}>
                <Avatar name={personName(item.peer)} path={item.peer.profile?.avatarUrl} token={token} size={52} />
                <View style={{ flex: 1 }}>
                  <T numberOfLines={1} style={[styles.name, missed && { color: colors.danger }]}>{name}</T>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                    <Ionicons name={item.outgoing ? "arrow-up" : "arrow-down"} size={14} color={missed ? colors.danger : colors.accent} />
                    <T numberOfLines={1} style={styles.meta}>{describe(item)} · {listTime(item.createdAt)}</T>
                  </View>
                </View>
                <IconButton name={item.video ? "videocam" : "videocam-outline"} label={`مكالمة فيديو مع ${personName(item.peer)}`} color={colors.accent} onPress={() => onCall(item, true)} />
                <IconButton name={item.video ? "call-outline" : "call"} label={`مكالمة صوتية مع ${personName(item.peer)}`} color={colors.accent} onPress={() => onCall(item, false)} />
              </View>
            );
          }} />
      )}
      <Fab icon="call" label="مكالمة جديدة" onPress={() => setPicking(true)} />
      {picking && <Picker token={token} conversations={conversations} onClose={() => setPicking(false)} onCall={(target, video) => { setPicking(false); onCall(target, video); }} />}
    </View>
  );
}

function Picker({ token, conversations, onClose, onCall }: { token: string; conversations: Conversation[]; onClose: () => void; onCall: (target: CallTarget, video: boolean) => void }) {
  const [query, setQuery] = useState("");
  const needle = cleanUsername(query);
  const people = conversations.filter(item => item.peer && (!needle || `${peerName(item)} ${item.peer.username ?? ""}`.toLowerCase().includes(needle)));
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityLabel="إغلاق" style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.55)" }} onPress={onClose} />
      <View style={styles.sheet}>
        <Header title="مكالمة جديدة"><IconButton name="close" label="إغلاق" onPress={onClose} /></Header>
        <TextInput accessibilityLabel="بحث" value={query} onChangeText={setQuery} placeholder="ابحث بالاسم أو المعرّف" placeholderTextColor={colors.muted} style={[shared.input, { marginHorizontal: 16, marginBottom: 8 }]} />
        <FlatList data={people} keyExtractor={item => item.id} keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}
          ListEmptyComponent={<View style={styles.center}><T style={{ color: colors.muted, textAlign: "center" }}>{conversations.length ? "لا توجد نتائج." : "ابدأ محادثة مع شخص أولاً، وبعدها تقدر تتصل فيه."}</T></View>}
          renderItem={({ item }) => (
            <View style={styles.row}>
              <Avatar name={peerName(item)} path={item.peer?.profile?.avatarUrl} token={token} size={48} />
              <View style={{ flex: 1 }}><Name verified={!!item.peer?.profile?.verifiedAt} style={styles.name}>{peerName(item)}</Name></View>
              <IconButton name="videocam-outline" label={`مكالمة فيديو مع ${peerName(item)}`} color={colors.accent} onPress={() => onCall({ conversationId: item.id, peer: item.peer! }, true)} />
              <IconButton name="call-outline" label={`مكالمة صوتية مع ${peerName(item)}`} color={colors.accent} onPress={() => onCall({ conversationId: item.id, peer: item.peer! }, false)} />
            </View>
          )} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, padding: 24 },
  filters: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingBottom: 10 },
  row: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 10 },
  name: { fontFamily: fonts.bold, fontSize: 16 },
  meta: { fontSize: 12, color: colors.muted, flexShrink: 1 },
  sheet: { height: "72%", borderTopStartRadius: 22, borderTopEndRadius: 22, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
});
