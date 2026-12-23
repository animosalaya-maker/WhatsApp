import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Socket } from "socket.io-client";
import { api, errorMessage } from "../api";
import { Avatar, Button, Header, IconButton, T } from "../components/ui";
import { duration, listTime } from "../format";
import { colors, fonts } from "../theme";
import { CallRecord, personName } from "../types";

const describe = (item: CallRecord) => item.outcome === "ANSWERED"
  ? `${item.outgoing ? "صادرة" : "واردة"}${item.durationMs !== null ? ` · ${duration(item.durationMs)}` : ""}`
  : item.outgoing ? (item.outcome === "DECLINED" ? "تم رفضها" : item.outcome === "CANCELLED" ? "أُلغيت" : "لم يتم الرد") : item.outcome === "DECLINED" ? "رفضتها" : "فائتة";

export function CallsScreen({ token, socket, onBack, onCall, notify }: { token: string; socket: Socket | null; onBack: () => void; onCall: (item: CallRecord, video: boolean) => void; notify: (message: string) => void }) {
  const [rows, setRows] = useState<CallRecord[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try { setRows(await api<CallRecord[]>("/calls", token)); } catch (e) { setFailed(true); notify(errorMessage(e, "تعذّر تحميل المكالمات")); }
  }, [token, notify]);
  useEffect(() => {
    void load();
    const refresh = () => { void load(); };
    socket?.on("call:history", refresh);
    return () => { socket?.off("call:history", refresh); };
  }, [load, socket]);

  return (
    <View style={{ flex: 1 }}>
      <Header title="المكالمات" onBack={onBack} />
      {!rows ? <View style={styles.center}>{failed ? <Button title="إعادة المحاولة" outline onPress={() => { void load(); }} /> : <ActivityIndicator color={colors.accent} />}</View> : (
        <FlatList data={rows} keyExtractor={item => item.id} contentContainerStyle={{ flexGrow: 1 }}
          ListEmptyComponent={<View style={styles.center}><Ionicons name="call-outline" size={54} color={colors.accent} /><T style={{ color: colors.muted }}>لا توجد مكالمات بعد.</T></View>}
          renderItem={({ item }) => {
            const missed = !item.outgoing && item.outcome !== "ANSWERED" && item.outcome !== "DECLINED";
            return (
              <View style={styles.row}>
                <Avatar name={personName(item.peer)} path={item.peer.profile?.avatarUrl} token={token} size={50} />
                <View style={{ flex: 1 }}>
                  <T numberOfLines={1} style={[styles.name, missed && { color: colors.danger }]}>{personName(item.peer)}</T>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
                    <Ionicons name={item.outgoing ? "arrow-up" : "arrow-down"} size={14} color={missed ? colors.danger : colors.accent} />
                    <T style={styles.meta}>{item.video ? "فيديو" : "صوتية"} · {describe(item)} · {listTime(item.createdAt)}</T>
                  </View>
                </View>
                <IconButton name={item.video ? "videocam-outline" : "call-outline"} label={`اتصال ${item.video ? "فيديو" : "صوتي"}`} color={colors.accent} onPress={() => onCall(item, item.video)} />
              </View>
            );
          }} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 10, padding: 24 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 10 },
  name: { fontFamily: fonts.bold, fontSize: 16 },
  meta: { fontSize: 12, color: colors.muted },
});
