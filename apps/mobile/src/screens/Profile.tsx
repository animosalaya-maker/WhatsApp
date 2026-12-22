import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Share, StyleSheet, Switch, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import { api, errorMessage } from "../api";
import { Avatar, Button, Chip, Header, IconButton, mediaSource, T } from "../components/ui";
import { calendarDate, clock } from "../format";
import { colors, fonts, shared } from "../theme";
import { BlockedUser, DeviceSession, Me, PrivacySettings, Profile, Visibility } from "../types";

type Common = { me: Me; token: string; notify: (message: string) => void };

export function ProfileScreen({ me, token, notify, onProfile, onEdit, onSettings }: Common & { onProfile: (profile: Profile) => void; onEdit: () => void; onSettings: () => void }) {
  const [uploading, setUploading] = useState<"avatar" | "cover" | null>(null);
  const { profile } = me;

  async function change(kind: "avatar" | "cover") {
    if (uploading) return;
    try {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], allowsEditing: true, aspect: kind === "avatar" ? [1, 1] : [16, 9], quality: 0.7 });
      const file = result.canceled ? null : result.assets[0];
      if (!file) return;
      setUploading(kind);
      const form = new FormData();
      form.append("file", { uri: file.uri, name: file.fileName || "photo.jpg", type: file.mimeType || "image/jpeg" } as any);
      onProfile(await api<Profile>(`/me/images/${kind}`, token, { method: "POST", body: form }));
    } catch (e) { notify(errorMessage(e, "تعذّر تغيير الصورة")); }
    finally { setUploading(null); }
  }

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
      <Header title="الملف الشخصي"><IconButton name="settings-outline" label="الإعدادات" onPress={onSettings} /></Header>
      <Pressable accessibilityRole="button" accessibilityLabel="تغيير الغلاف" onPress={() => { void change("cover"); }}>
        {profile.coverUrl?.startsWith("/media/") ? <Image source={mediaSource(profile.coverUrl, token)} style={styles.cover} />
          : <LinearGradient colors={["#0b5450", "#072a30", colors.background]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.cover} />}
        <View style={styles.coverIcon}>{uploading === "cover" ? <ActivityIndicator size="small" color={colors.accent} /> : <Ionicons name="image-outline" size={18} color={colors.accent} />}</View>
      </Pressable>
      <View style={styles.identity}>
        <Pressable accessibilityRole="button" accessibilityLabel="تغيير الصورة الشخصية" onPress={() => { void change("avatar"); }} style={styles.avatarRing}>
          <Avatar name={profile.displayName} path={profile.avatarUrl} token={token} size={104} />
          <View style={styles.camera}>{uploading === "avatar" ? <ActivityIndicator size="small" color={colors.onAccent} /> : <Ionicons name="camera" size={16} color={colors.onAccent} />}</View>
        </Pressable>
        <T style={styles.name}>{profile.displayName}</T>
        {!!profile.username && <T style={{ color: colors.muted }}>{`\u2066@${profile.username}\u2069`}</T>}
        {!!profile.bio && <T style={{ textAlign: "center", marginTop: 6 }}>{profile.bio}</T>}
      </View>
      <View style={{ padding: 16, gap: 12 }}>
        <Button title="تعديل الملف الشخصي" outline onPress={onEdit} />
        <View style={[shared.card, shared.row, { paddingStart: 16, paddingVertical: 8 }]}>
          <View style={{ flex: 1 }}>
            <T style={{ color: colors.muted, fontSize: 12 }}>معرّف وصل الخاص بك</T>
            <T selectable style={{ fontFamily: fonts.bold, color: colors.accent, fontSize: 16 }}>{me.waslId}</T>
          </View>
          <IconButton name="copy-outline" label="نسخ المعرّف" onPress={() => { void Clipboard.setStringAsync(me.waslId).then(() => notify("تم نسخ المعرّف.")); }} />
          <IconButton name="share-social-outline" label="مشاركة المعرّف" onPress={() => { void Share.share({ message: `راسلني على وصل. معرّفي: ${me.waslId}` }); }} />
        </View>
      </View>
    </ScrollView>
  );
}

export function EditProfileScreen({ me, token, onProfile, onBack }: Omit<Common, "notify"> & { onProfile: (profile: Profile) => void; onBack: () => void }) {
  const [name, setName] = useState(me.profile.displayName);
  const [username, setUsername] = useState(me.profile.username ?? "");
  const [bio, setBio] = useState(me.profile.bio ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true); setError("");
    try {
      onProfile(await api<Profile>("/me/profile", token, { method: "PATCH", body: JSON.stringify({ displayName: name.trim(), username: username.trim() || null, bio: bio.trim() }) }));
      onBack();
    } catch (e) { setError(errorMessage(e, "تعذّر حفظ الملف الشخصي")); setBusy(false); }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Header title="تعديل الملف الشخصي" onBack={onBack} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 8 }}>
        <T>الاسم الظاهر</T>
        <TextInput accessibilityLabel="الاسم الظاهر" value={name} onChangeText={setName} maxLength={60} style={shared.input} />
        <T>اسم المستخدم</T>
        <TextInput accessibilityLabel="اسم المستخدم" value={username} onChangeText={setUsername} maxLength={24} autoCapitalize="none" autoCorrect={false} placeholder="3 إلى 24 حرفاً إنجليزياً أو رقماً أو _" placeholderTextColor={colors.muted} style={shared.input} />
        <T>النبذة</T>
        <TextInput accessibilityLabel="النبذة" value={bio} onChangeText={setBio} maxLength={160} multiline style={[shared.input, { minHeight: 96, textAlignVertical: "top" }]} />
        {!!error && <T style={{ color: colors.danger }}>{error}</T>}
        <View style={{ height: 6 }} />
        <Button title="حفظ" busy={busy} disabled={name.trim().length < 2} onPress={() => { void save(); }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const VISIBILITY: [Visibility, string][] = [["EVERYONE", "الجميع"], ["CONTACTS", "جهات الاتصال"], ["NOBODY", "لا أحد"]];
const FIELDS: ["lastSeenVisibility" | "profileVisibility" | "aboutVisibility", string][] = [["lastSeenVisibility", "آخر ظهور ومتصل الآن"], ["profileVisibility", "الصورة والاسم"], ["aboutVisibility", "النبذة"]];

export function SettingsScreen({ token, notify, onBack, onLogout, onChanged }: Omit<Common, "me"> & { onBack: () => void; onLogout: () => void; onChanged: () => void }) {
  const [privacy, setPrivacy] = useState<PrivacySettings | null>(null);
  const [blocked, setBlocked] = useState<BlockedUser[]>([]);
  const [devices, setDevices] = useState<DeviceSession[]>([]);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [settings, blocks, sessions] = await Promise.all([api<PrivacySettings>("/safety/privacy", token), api<BlockedUser[]>("/safety/blocks", token), api<DeviceSession[]>("/sessions", token)]);
      setPrivacy(settings); setBlocked(blocks); setDevices(sessions);
    } catch (e) { setFailed(true); notify(errorMessage(e, "تعذّر تحميل الإعدادات")); }
  }, [token, notify]);
  useEffect(() => { void load(); }, [load]);

  async function save(patch: Partial<PrivacySettings>) {
    const previous = privacy;
    setPrivacy(current => current && { ...current, ...patch });
    try { setPrivacy(await api<PrivacySettings>("/safety/privacy", token, { method: "PATCH", body: JSON.stringify(patch) })); }
    catch (e) { setPrivacy(previous); notify(errorMessage(e, "تعذّر حفظ الإعداد")); }
  }
  const run = async (path: string) => { try { await api(path, token, { method: "DELETE" }); await load(); onChanged(); } catch (e) { notify(errorMessage(e, "تعذّر تنفيذ الطلب")); } };

  return (
    <View style={{ flex: 1 }}>
      <Header title="الإعدادات" onBack={onBack} />
      {!privacy ? <View style={{ flex: 1, justifyContent: "center", padding: 24 }}>{failed ? <Button title="إعادة المحاولة" outline onPress={() => { void load(); }} /> : <ActivityIndicator color={colors.accent} />}</View> : (
        <ScrollView contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 40 }}>
          <T style={styles.section}>الخصوصية</T>
          <View style={[shared.card, { padding: 16, gap: 14 }]}>
            {FIELDS.map(([field, label]) => (
              <View key={field} style={{ gap: 8 }}>
                <T>{label}</T>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{VISIBILITY.map(([value, title]) => <Chip key={value} title={title} active={privacy[field] === value} onPress={() => { void save({ [field]: value }); }} />)}</View>
              </View>
            ))}
            <View style={shared.row}>
              <T style={{ flex: 1 }}>مؤشرات القراءة</T>
              <Switch accessibilityLabel="مؤشرات القراءة" value={privacy.readReceipts} trackColor={{ true: colors.accentDark, false: colors.line }} thumbColor={privacy.readReceipts ? colors.accent : colors.muted} onValueChange={value => { void save({ readReceipts: value }); }} />
            </View>
          </View>
          <T style={styles.section}>الأجهزة المتصلة</T>
          <View style={shared.card}>{devices.map(item => (
            <View key={item.id} style={styles.line}>
              <Ionicons name={item.deviceType === "WEB" ? "desktop-outline" : "phone-portrait-outline"} size={22} color={colors.accent} />
              <View style={{ flex: 1 }}><T>{item.deviceName || "جهاز"}{item.isCurrent ? " · هذا الجهاز" : ""}</T><T style={{ color: colors.muted, fontSize: 11 }}>آخر نشاط {calendarDate(item.lastSeenAt)} {clock(item.lastSeenAt)}</T></View>
              {!item.isCurrent && <Pressable accessibilityRole="button" hitSlop={12} onPress={() => { void run(`/sessions/${item.id}`); }}><T style={{ color: colors.danger }}>إنهاء</T></Pressable>}
            </View>
          ))}</View>
          <T style={styles.section}>المحظورون</T>
          <View style={shared.card}>{blocked.length ? blocked.map(({ blocked: user }) => (
            <View key={user.waslId} style={styles.line}>
              <T style={{ flex: 1 }}>{user.profile?.displayName || user.waslId}</T>
              <Pressable accessibilityRole="button" hitSlop={12} onPress={() => { void run(`/safety/blocks/${user.waslId}`); }}><T style={{ color: colors.accent }}>إلغاء الحظر</T></Pressable>
            </View>
          )) : <T style={{ padding: 16, color: colors.muted }}>لا يوجد محظورون.</T>}</View>
          <Button title="تسجيل الخروج" outline danger icon="log-out-outline" onPress={() => Alert.alert("تسجيل الخروج؟", undefined, [{ text: "إلغاء", style: "cancel" }, { text: "خروج", style: "destructive", onPress: onLogout }])} />
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { height: 170, width: "100%", backgroundColor: colors.raised },
  coverIcon: { position: "absolute", top: 12, end: 12, width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(3,7,9,0.65)", alignItems: "center", justifyContent: "center" },
  identity: { alignItems: "center", marginTop: -56, paddingHorizontal: 24 },
  avatarRing: { borderRadius: 58, borderWidth: 3, borderColor: colors.accent, backgroundColor: colors.background, padding: 1 },
  camera: { position: "absolute", bottom: 0, start: 0, width: 32, height: 32, borderRadius: 16, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  name: { fontFamily: fonts.bold, fontSize: 21, marginTop: 8 },
  section: { fontFamily: fonts.bold, fontSize: 16, marginTop: 6 },
  line: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
});
