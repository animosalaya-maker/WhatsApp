import React, { useState } from "react";
import { ActivityIndicator, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as ImagePicker from "expo-image-picker";
import { LinearGradient } from "expo-linear-gradient";
import { api, errorMessage } from "../api";
import { Avatar, Button, Header, IconButton, mediaSource, T, Verified } from "../components/ui";
import { UsernameField } from "../components/UsernameField";
import { LinkRow, network, NETWORKS, networkOf, shortUrl, toRow, toUrl } from "../links";
import { colors, fonts, shared } from "../theme";
import { handle, inviteText, isUsername, Me, Profile } from "../types";
import { PersonReels, Viewing } from "./Reels";

type Common = { me: Me; token: string; notify: (message: string) => void };

export function ProfileScreen({ me, token, notify, onProfile, onEdit, onSettings, reelVersion, onReel }: Common & { reelVersion: number; onReel: (viewing: Viewing) => void; onProfile: (profile: Profile) => void; onEdit: () => void; onSettings: () => void }) {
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
        <View style={[shared.row, { gap: 6, marginTop: 8 }]}><T style={styles.name}>{profile.displayName}</T>{!!profile.verifiedAt && <Verified size={20} />}</View>
        {!!profile.bio && <T style={{ textAlign: "center", marginTop: 4 }}>{profile.bio}</T>}
        <LinkIcons links={profile.links ?? []} notify={notify} />
      </View>
      <View style={{ padding: 16, gap: 12 }}>
        <Button title="تعديل الملف الشخصي" outline onPress={onEdit} />
        <View style={[shared.card, shared.row, { paddingStart: 16, paddingVertical: 8 }]}>
          <View style={{ flex: 1 }}>
            <T style={{ color: colors.muted, fontSize: 12 }}>معرّفك الشخصي</T>
            <T selectable style={{ fontFamily: fonts.bold, color: colors.accent, fontSize: 17 }}>{handle(profile.username ?? "")}</T>
          </View>
          <IconButton name="copy-outline" label="نسخ المعرّف" onPress={() => { void Clipboard.setStringAsync(`@${profile.username}`).then(() => notify("تم نسخ المعرّف.")); }} />
          <IconButton name="share-social-outline" label="مشاركة المعرّف" onPress={() => { void Share.share({ message: inviteText(profile.username ?? "") }); }} />
        </View>
      </View>
      <PersonReels waslId={me.waslId} own token={token} version={reelVersion} notify={notify} onOpen={onReel} />
    </ScrollView>
  );
}

/** Known networks as round icons; other sites keep their address. */
export function LinkIcons({ links, notify }: { links: string[]; notify: (message: string) => void }) {
  if (!links.length) return null;
  return <View style={styles.links}>{links.map(url => {
    const { key, icon, color, label } = networkOf(url);
    return <Pressable key={url} accessibilityRole="link" accessibilityLabel={key === "site" ? shortUrl(url) : label} onPress={() => { void Linking.openURL(url).catch(() => notify("تعذّر فتح الرابط.")); }} style={({ pressed }) => [styles.linkIcon, pressed && { opacity: 0.6 }]}>
      <Ionicons name={icon} size={22} color={color} />{key === "site" && <T numberOfLines={1} style={{ fontSize: 13, maxWidth: 170 }}>{`\u2066${shortUrl(url)}\u2069`}</T>}
    </Pressable>;
  })}</View>;
}

export function EditProfileScreen({ me, token, onProfile, onBack }: Omit<Common, "notify"> & { onProfile: (profile: Profile) => void; onBack: () => void }) {
  const [name, setName] = useState(me.profile.displayName);
  const [username, setUsername] = useState(me.profile.username ?? "");
  const [bio, setBio] = useState(me.profile.bio ?? "");
  const [phone, setPhone] = useState(me.profile.phone ?? "");
  const [links, setLinks] = useState<LinkRow[]>(() => (me.profile.links ?? []).map(toRow));
  const [choosing, setChoosing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    const urls = links.map(toUrl);
    const wrong = urls.indexOf(undefined);
    if (wrong >= 0) return setError(`${network(links[wrong].network).label}: ${links[wrong].network === "site" ? "الرابط غير صحيح." : "الاسم غير صحيح."}`);
    const clean = urls.filter((url): url is string => !!url);
    if (phone.trim() && !/^\+?[0-9\s()-]{7,20}$/.test(phone.trim())) return setError("رقم الهاتف غير صحيح.");
    setBusy(true); setError("");
    try {
      onProfile(await api<Profile>("/me/profile", token, { method: "PATCH", body: JSON.stringify({ displayName: name.trim(), username, bio: bio.trim(), phone: phone.trim(), links: clean }) }));
      onBack();
    } catch (e) { setError(errorMessage(e, "تعذّر حفظ الملف الشخصي")); setBusy(false); }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Header title="تعديل الملف الشخصي" onBack={onBack} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 8 }}>
        <T>الاسم الظاهر</T>
        <TextInput accessibilityLabel="الاسم الظاهر" value={name} onChangeText={setName} maxLength={60} style={shared.input} />
        <T>المعرّف الشخصي</T>
        <UsernameField value={username} onChange={setUsername} current={me.profile.username} />
        <T>النبذة</T>
        <TextInput accessibilityLabel="النبذة" value={bio} onChangeText={setBio} maxLength={160} multiline style={[shared.input, { minHeight: 96, textAlignVertical: "top" }]} />
        <T>رقم الهاتف (اختياري)</T>
        <TextInput accessibilityLabel="رقم الهاتف" value={phone} onChangeText={setPhone} maxLength={20} keyboardType="phone-pad" placeholder="+90 5xx xxx xx xx" placeholderTextColor={colors.muted} style={shared.input} />
        <T style={{ color: colors.muted, fontSize: 12 }}>يظهر لمن راسلتهم، ويمكنك إخفاؤه من الإعدادات.</T>
        <T>الروابط</T>
        {links.map((link, index) => {
          const { icon, color, label } = network(link.network);
          return (
            <View key={index} style={[shared.row, { gap: 8 }]}>
              <Ionicons name={icon} size={24} color={color} accessibilityLabel={label} />
              <TextInput accessibilityLabel={label} value={link.value} onChangeText={value => setLinks(current => current.map((item, i) => i === index ? { ...item, value } : item))} maxLength={190} keyboardType={link.network === "site" ? "url" : "default"} autoCapitalize="none" autoCorrect={false} placeholder={link.network === "site" ? "example.com" : `اسمك على ${label}`} placeholderTextColor={colors.muted} style={[shared.input, { flex: 1, textAlign: link.value || link.network === "site" ? "left" : "right" }]} />
              <IconButton name="close" label={`حذف ${label}`} color={colors.muted} onPress={() => setLinks(current => current.filter((_, i) => i !== index))} />
            </View>
          );
        })}
        {links.length < 5 && <Button title="إضافة رابط" outline icon="add" onPress={() => setChoosing(true)} />}
        {!!error && <T style={{ color: colors.danger }}>{error}</T>}
        <View style={{ height: 6 }} />
        <Button title="حفظ" busy={busy} disabled={name.trim().length < 2 || !isUsername(username)} onPress={() => { void save(); }} />
      </ScrollView>
      <Modal visible={choosing} transparent animationType="fade" onRequestClose={() => setChoosing(false)}>
        <Pressable accessibilityLabel="إغلاق" style={styles.scrim} onPress={() => setChoosing(false)}><View style={[shared.card, styles.networks]}>
          {NETWORKS.map(({ key, label, icon, color }) => <Pressable key={key} accessibilityRole="button" onPress={() => { setChoosing(false); setLinks(current => [...current, { network: key, value: "" }]); }} style={{ width: 66, alignItems: "center", gap: 4 }}><View style={styles.linkIcon}><Ionicons name={icon} size={23} color={color} /></View><T style={{ fontSize: 12 }}>{label}</T></Pressable>)}
        </View></Pressable>
      </Modal>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  cover: { height: 170, width: "100%", backgroundColor: colors.raised },
  coverIcon: { position: "absolute", top: 12, end: 12, width: 36, height: 36, borderRadius: 18, backgroundColor: "rgba(3,7,9,0.65)", alignItems: "center", justifyContent: "center" },
  identity: { alignItems: "center", marginTop: -56, paddingHorizontal: 24 },
  avatarRing: { borderRadius: 58, borderWidth: 3, borderColor: colors.accent, backgroundColor: colors.background, padding: 1 },
  camera: { position: "absolute", bottom: 0, start: 0, width: 32, height: 32, borderRadius: 16, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  name: { fontFamily: fonts.bold, fontSize: 21 },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 10, marginTop: 12 },
  linkIcon: { minWidth: 46, height: 46, paddingHorizontal: 12, borderRadius: 23, flexDirection: "row", gap: 7, alignItems: "center", justifyContent: "center", backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line },
  scrim: { flex: 1, justifyContent: "center", padding: 26, backgroundColor: "rgba(0,0,0,0.6)" },
  networks: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 14, padding: 18 },
});
