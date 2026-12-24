import React, { useEffect, useMemo, useState } from "react";
import { BackHandler, FlatList, Modal, Pressable, RefreshControl, ScrollView, Share, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Avatar, Button, Chip, Fab, Header, IconButton, Name, T } from "../components/ui";
import { useSheet } from "../components/Sheet";
import { listTime, preview } from "../format";
import { colors, fonts, shared } from "../theme";
import { ChatPreferences, cleanUsername, Conversation, inviteText, isUsername, Me, peerName } from "../types";
import { isMuted } from "./Contact";

type Filter = "all" | "unread" | "favorite" | `list:${string}`;

export function ChatsScreen({ me, token, conversations, online, typing, onOpen, onRefresh, onPrefer, onNewChat, onNotes }: {
  me: Me; token: string; conversations: Conversation[]; online: boolean; typing: string[];
  onOpen: (item: Conversation) => void; onRefresh: () => Promise<void>; onPrefer: (item: Conversation, change: ChatPreferences) => void; onNewChat: () => void; onNotes: () => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [archive, setArchive] = useState(false);
  const [query, setQuery] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const sheet = useSheet();
  const open = conversations.filter(item => !item.archived);
  const archived = conversations.length - open.length;
  const lists = useMemo(() => [...new Set(conversations.flatMap(item => item.lists ?? []))], [conversations]);
  const matches = (item: Conversation, key: Filter) => key === "all" || (key === "unread" ? !!item.unreadCount : key === "favorite" ? !!item.favorite : !!item.lists?.includes(key.slice(5)));
  // A list disappears with its last chat.
  const current: Filter = filter.startsWith("list:") && !lists.includes(filter.slice(5)) ? "all" : filter;
  const needle = cleanUsername(query);
  const rows = conversations
    // Searching looks everywhere, also in the archive.
    .filter(item => needle ? `${peerName(item)} ${item.peer?.username ?? ""}`.toLowerCase().includes(needle) : archive ? item.archived : !item.archived && matches(item, current))
    .map((item, index) => ({ item, index })).sort((a, b) => Number(!!b.item.pinnedAt) - Number(!!a.item.pinnedAt) || a.index - b.index).map(({ item }) => item);
  const count = (key: Filter) => open.filter(item => matches(item, key)).length;
  const title = (name: string, key: Filter) => { const value = count(key); return value ? `${name} ${value}` : name; };
  useEffect(() => {
    if (!archive) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => { setArchive(false); return true; });
    return () => subscription.remove();
  }, [archive]);
  const menu = (item: Conversation) => sheet.open({ title: peerName(item), actions: [
    { icon: "pin-outline", title: item.pinnedAt ? "إلغاء التثبيت" : "تثبيت", onPress: () => onPrefer(item, { pinned: !item.pinnedAt }) },
    { icon: item.favorite ? "heart-dislike-outline" : "heart-outline", title: item.favorite ? "إزالة من المفضلة" : "إضافة إلى المفضلة", onPress: () => onPrefer(item, { favorite: !item.favorite }) },
    { icon: "archive-outline", title: item.archived ? "إخراج من الأرشيف" : "أرشفة", onPress: () => onPrefer(item, { archived: !item.archived }) },
    { icon: "notifications-off-outline", title: isMuted(item.mutedUntil) ? "تشغيل الإشعارات" : "كتم الإشعارات", onPress: () => onPrefer(item, { muteSeconds: isMuted(item.mutedUntil) ? 0 : -1 }) },
  ] });

  return (
    <View style={{ flex: 1 }}>
      {archive ? <Header title="مؤرشفة" onBack={() => setArchive(false)} /> : <View style={styles.header}>
        <View style={{ flex: 1 }}><T style={styles.brand}>وصل</T>{!online && <T style={styles.offline}>جارٍ الاتصال…</T>}</View>
        <IconButton name="ellipsis-vertical" label="خيارات" onPress={() => sheet.open({ actions: [
          { icon: "chatbubble-ellipses-outline", title: "محادثة جديدة", onPress: onNewChat },
          { icon: "document-text-outline", title: "ملاحظاتي الشخصية", onPress: onNotes },
          { icon: "share-social-outline", title: "مشاركة معرّفي", onPress: () => { void Share.share({ message: inviteText(me.profile.username ?? "") }); } },
        ] })} />
      </View>}
      {!archive && <View style={styles.search}><Ionicons name="search" size={20} color={colors.muted} /><TextInput accessibilityLabel="بحث في الدردشات" value={query} onChangeText={setQuery} placeholder="ابحث بالاسم أو المعرّف" placeholderTextColor={colors.muted} style={styles.searchInput} />{!!query && <IconButton name="close" size={19} label="مسح البحث" onPress={() => setQuery("")} />}</View>}
      {!archive && <View><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        <Chip title="الكل" active={current === "all"} onPress={() => setFilter("all")} />
        <Chip title={title("غير مقروءة", "unread")} active={current === "unread"} onPress={() => setFilter("unread")} />
        <Chip title={title("المفضلة", "favorite")} active={current === "favorite"} onPress={() => setFilter("favorite")} />
        {lists.map(name => <Chip key={name} title={title(name, `list:${name}`)} active={current === `list:${name}`} onPress={() => setFilter(`list:${name}`)} />)}
      </ScrollView></View>}
      <FlatList
        data={rows}
        keyExtractor={item => item.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 90 }}
        refreshControl={<RefreshControl refreshing={refreshing} tintColor={colors.accent} colors={[colors.accent]} progressBackgroundColor={colors.raised}
          onRefresh={async () => { setRefreshing(true); try { await onRefresh(); } finally { setRefreshing(false); } }} />}
        ListHeaderComponent={!archive && !needle && archived ? <Pressable accessibilityRole="button" onPress={() => setArchive(true)} android_ripple={{ color: colors.raised }} style={styles.archive}><Ionicons name="archive-outline" size={23} color={colors.muted} /><T style={{ flex: 1, fontFamily: fonts.medium, fontSize: 15 }}>مؤرشفة</T><T style={styles.time}>{archived}</T></Pressable> : null}
        ListEmptyComponent={conversations.length ? <T style={styles.none}>لا توجد نتائج.</T> : (
          <View style={styles.empty}>
            <Ionicons name="chatbubbles-outline" size={58} color={colors.accent} />
            <T style={styles.emptyTitle}>لا توجد محادثات بعد</T>
            <T style={styles.emptyText}>شارك معرّفك مع أصدقائك، أو ابدأ محادثة بمعرّف أحدهم.</T>
            <Button title="بدء محادثة" onPress={onNewChat} />
            <Button title="مشاركة معرّفي" outline onPress={() => { void Share.share({ message: inviteText(me.profile.username ?? "") }); }} />
          </View>
        )}
        renderItem={({ item }) => {
          const mine = item.lastMessage?.senderId === me.id;
          const read = !!item.lastMessage && !!item.peerReadAt && item.peerReadAt >= item.lastMessage.createdAt;
          return (
            <Pressable onPress={() => onOpen(item)} android_ripple={{ color: colors.raised }} style={styles.item}
              onLongPress={() => menu(item)}>
              <View><Avatar name={peerName(item)} path={(item.self ? me.profile : item.peer?.profile)?.avatarUrl} token={token} size={54} />{!!item.disappearSeconds && <View style={styles.timer}><Ionicons name="timer-outline" size={15} color={colors.text} /></View>}</View>
              <View style={{ flex: 1 }}>
                <Name verified={!!item.peer?.profile?.verifiedAt} style={styles.name}>{peerName(item)}</Name>
                {typing.includes(item.id) ? <T style={{ color: colors.accent, fontSize: 13 }}>يكتب…</T> : <View style={[shared.row, { gap: 4 }]}>
                  {mine && !item.self && <Ionicons name={read ? "checkmark-done" : "checkmark"} size={16} color={read ? colors.accent : colors.muted} />}
                  <T numberOfLines={1} style={{ flex: 1, color: item.unreadCount ? colors.text : colors.muted, fontSize: 13 }}>{item.lastMessage ? preview(item.lastMessage) : item.self ? "اكتب لنفسك ما تريد تذكّره" : ""}</T>
                </View>}
              </View>
              <View style={styles.side}>
                {item.lastMessage && <T style={[styles.time, !!item.unreadCount && { color: colors.accent }]}>{listTime(item.lastMessage.createdAt)}</T>}
                <View style={[shared.row, { gap: 5 }]}>
                  {isMuted(item.mutedUntil) && <Ionicons name="notifications-off" size={15} color={colors.muted} />}
                  {item.pinnedAt && <Ionicons name="pin" size={16} color={colors.muted} />}
                  {!!item.unreadCount && <View style={styles.badge}><T style={styles.badgeText}>{item.unreadCount > 99 ? "99+" : item.unreadCount}</T></View>}
                </View>
              </View>
            </Pressable>
          );
        }}
      />
      {!archive && <Fab icon="chatbubble-ellipses" label="محادثة جديدة" onPress={onNewChat} />}
      {sheet.node}
    </View>
  );
}

export function NewChatSheet({ me, open, busy, error, onClose, onStart }: { me: Me; open: boolean; busy: boolean; error: string; onClose: () => void; onStart: (username: string) => void }) {
  const [target, setTarget] = useState("");
  const close = () => { setTarget(""); onClose(); };
  const username = cleanUsername(target);
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={close}>
      <Pressable accessibilityLabel="إغلاق" style={styles.scrim} onPress={close} />
      <View style={styles.sheet}>
        <T style={styles.emptyTitle}>محادثة جديدة</T>
        <T style={{ color: colors.muted }}>اكتب المعرّف الشخصي لصديقك.</T>
        <TextInput autoFocus accessibilityLabel="المعرّف الشخصي" value={target} onChangeText={setTarget} placeholder="@ahmad_99" placeholderTextColor={colors.muted} autoCapitalize="none" autoCorrect={false} maxLength={25} style={[shared.input, { textAlign: "center" }]} />
        {!!error && <T style={{ color: colors.danger }}>{error}</T>}
        <Button title="بدء المحادثة" busy={busy} disabled={!isUsername(username)} onPress={() => onStart(username)} />
        <Button title="مشاركة معرّفي" outline icon="share-social-outline" onPress={() => { void Share.share({ message: inviteText(me.profile.username ?? "") }); }} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: { height: 60, flexDirection: "row", alignItems: "center", paddingStart: 18, paddingEnd: 8 },
  brand: { fontFamily: fonts.bold, fontSize: 25, lineHeight: 38, color: colors.accent },
  search: { flexDirection: "row", alignItems: "center", gap: 10, height: 48, borderRadius: 24, marginHorizontal: 16, marginBottom: 12, paddingStart: 16, paddingEnd: 4, backgroundColor: colors.raised },
  searchInput: { flex: 1, fontFamily: fonts.regular, fontSize: 15, color: colors.text, textAlign: "right", paddingVertical: 0 },
  archive: { flexDirection: "row", alignItems: "center", gap: 26, paddingStart: 32, paddingEnd: 20, minHeight: 50 },
  timer: { position: "absolute", bottom: -2, end: -2, width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center", backgroundColor: colors.background },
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
