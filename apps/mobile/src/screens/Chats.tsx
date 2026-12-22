import React, { useMemo, useState } from "react";
import { Alert, FlatList, Modal, Pressable, RefreshControl, ScrollView, Share, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Avatar, Button, Chip, IconButton, T } from "../components/ui";
import { listTime, preview } from "../format";
import { colors, fonts, shared } from "../theme";
import { Conversation, Me, peerName } from "../types";

type Filter = "all" | "unread" | "favorite";

export function ChatsScreen({ me, token, conversations, online, onOpen, onRefresh, onFavorite, onNewChat }: {
  me: Me; token: string; conversations: Conversation[]; online: boolean;
  onOpen: (item: Conversation) => void; onRefresh: () => Promise<void>; onFavorite: (item: Conversation) => void; onNewChat: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return conversations.filter(item =>
      (filter === "all" || (filter === "unread" ? !!item.unreadCount : !!item.favorite)) &&
      (!needle || `${peerName(item)} ${item.peer?.profile?.username ?? ""} ${item.peer?.waslId ?? ""}`.toLowerCase().includes(needle)));
  }, [conversations, filter, query]);

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.header}>
        <IconButton name="create-outline" label="محادثة جديدة" onPress={onNewChat} />
        <View style={{ flex: 1, alignItems: "center" }}>
          <T style={styles.brand}>WASL</T>
          {!online && <T style={styles.offline}>جارٍ الاتصال…</T>}
        </View>
        <IconButton name={searching ? "close" : "search"} label={searching ? "إغلاق البحث" : "بحث"} onPress={() => { setSearching(value => !value); setQuery(""); }} />
      </View>
      {searching && <TextInput autoFocus accessibilityLabel="بحث في الدردشات" value={query} onChangeText={setQuery} placeholder="ابحث بالاسم أو المعرّف" placeholderTextColor={colors.muted} style={[shared.input, { marginHorizontal: 16, marginBottom: 10 }]} />}
      <View><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        <Chip title="الكل" active={filter === "all"} onPress={() => setFilter("all")} />
        <Chip title="غير مقروءة" active={filter === "unread"} onPress={() => setFilter("unread")} />
        <Chip title="المفضلة" active={filter === "favorite"} onPress={() => setFilter("favorite")} />
      </ScrollView></View>
      <FlatList
        data={rows}
        keyExtractor={item => item.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 90 }}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accent} colors={[colors.accent]} progressBackgroundColor={colors.raised}
          onRefresh={async () => { setRefreshing(true); try { await onRefresh(); } finally { setRefreshing(false); } }} />}
        ListEmptyComponent={conversations.length ? <T style={styles.none}>لا توجد نتائج.</T> : (
          <View style={styles.empty}>
            <Ionicons name="chatbubbles-outline" size={58} color={colors.accent} />
            <T style={styles.emptyTitle}>لا توجد محادثات بعد</T>
            <T style={styles.emptyText}>شارك معرّفك مع أصدقائك، أو ابدأ محادثة بمعرّف أحدهم.</T>
            <Button title="بدء محادثة" onPress={onNewChat} />
            <Button title="مشاركة معرّفي" outline onPress={() => { void Share.share({ message: `راسلني على وصل. معرّفي: ${me.waslId}` }); }} />
          </View>
        )}
        renderItem={({ item }) => {
          const mine = item.lastMessage?.senderId === me.id;
          const read = !!item.lastMessage && !!item.peerReadAt && item.peerReadAt >= item.lastMessage.createdAt;
          return (
            <Pressable onPress={() => onOpen(item)} android_ripple={{ color: colors.raised }} style={styles.item}
              onLongPress={() => Alert.alert(peerName(item), undefined, [
                { text: item.favorite ? "إزالة من المفضلة" : "إضافة إلى المفضلة", onPress: () => onFavorite(item) },
                { text: "إلغاء", style: "cancel" },
              ])}>
              <Avatar name={peerName(item)} path={item.peer?.profile?.avatarUrl} token={token} size={54} />
              <View style={{ flex: 1 }}>
                <T numberOfLines={1} style={styles.name}>{peerName(item)}</T>
                <T numberOfLines={1} style={{ color: item.unreadCount ? colors.text : colors.muted, fontSize: 13 }}>{preview(item.lastMessage)}</T>
              </View>
              <View style={styles.side}>
                {item.lastMessage && <T style={[styles.time, !!item.unreadCount && { color: colors.accent }]}>{listTime(item.lastMessage.createdAt)}</T>}
                <View style={[shared.row, { gap: 5 }]}>
                  {item.favorite && <Ionicons name="star" size={14} color={colors.accent} />}
                  {item.unreadCount ? <View style={styles.badge}><T style={styles.badgeText}>{item.unreadCount > 99 ? "99+" : item.unreadCount}</T></View>
                    : mine ? <Ionicons name={read ? "checkmark-done" : "checkmark"} size={17} color={read ? colors.accent : colors.muted} /> : null}
                </View>
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

export function NewChatSheet({ me, open, busy, error, onClose, onStart }: { me: Me; open: boolean; busy: boolean; error: string; onClose: () => void; onStart: (waslId: string) => void }) {
  const [target, setTarget] = useState("");
  const close = () => { setTarget(""); onClose(); };
  const id = target.trim().toUpperCase();
  const normalized = /^[A-F0-9]{12}$/.test(id) ? `WASL-${id}` : id;
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={close}>
      <Pressable accessibilityLabel="إغلاق" style={styles.scrim} onPress={close} />
      <View style={styles.sheet}>
        <T style={styles.emptyTitle}>محادثة جديدة</T>
        <T style={{ color: colors.muted }}>اكتب معرّف وصل الخاص بالشخص.</T>
        <TextInput autoFocus accessibilityLabel="معرّف وصل" value={target} onChangeText={setTarget} placeholder="WASL-XXXXXXXXXXXX" placeholderTextColor={colors.muted} autoCapitalize="characters" autoCorrect={false} maxLength={24} style={[shared.input, { textAlign: "center", letterSpacing: 1 }]} />
        {!!error && <T style={{ color: colors.danger }}>{error}</T>}
        <Button title="بدء المحادثة" busy={busy} disabled={!/^WASL-[A-F0-9]{12}$/.test(normalized)} onPress={() => onStart(normalized)} />
        <Button title="مشاركة معرّفي" outline icon="share-social-outline" onPress={() => { void Share.share({ message: `راسلني على وصل. معرّفي: ${me.waslId}` }); }} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: { height: 60, flexDirection: "row", alignItems: "center", paddingHorizontal: 10 },
  brand: { fontFamily: fonts.bold, fontSize: 24, lineHeight: 36, letterSpacing: 1 },
  offline: { color: colors.muted, fontSize: 10, lineHeight: 14 },
  filters: { gap: 8, paddingHorizontal: 16, paddingBottom: 10 },
  item: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 11 },
  name: { fontFamily: fonts.bold, fontSize: 16 },
  side: { alignItems: "flex-end", gap: 4 },
  time: { fontSize: 11, color: colors.muted },
  badge: { minWidth: 21, height: 21, borderRadius: 11, paddingHorizontal: 6, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  badgeText: { fontFamily: fonts.bold, fontSize: 11, lineHeight: 17, color: colors.onAccent },
  none: { textAlign: "center", color: colors.muted, padding: 30 },
  empty: { flex: 1, justifyContent: "center", padding: 32, gap: 12 },
  emptyTitle: { fontFamily: fonts.bold, fontSize: 19, textAlign: "center" },
  emptyText: { textAlign: "center", color: colors.muted, marginBottom: 8 },
  scrim: { flex: 1, backgroundColor: "rgba(0,0,0,0.6)" },
  sheet: { padding: 22, paddingBottom: 30, gap: 12, backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderTopWidth: 1, borderColor: colors.accentDark },
});
