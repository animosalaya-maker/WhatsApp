import React, { useEffect, useState } from "react";
import { ActivityIndicator, BackHandler, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { api, errorMessage } from "../api";
import { Slide } from "../components/Motion";
import { Row } from "../components/Row";
import { Avatar, Button, Header, IconButton, IconName, mediaSource, T } from "../components/ui";
import { UsernameField } from "../components/UsernameField";
import { LinkRow, network, NETWORKS, networkOf, shortUrl, toRow, toUrl } from "../links";
import { colors, fonts, shared } from "../theme";
import { isUsername, Me, Profile } from "../types";

type Common = { me: Me; token: string; notify: (message: string) => void };

type Part = "name" | "bio" | "username" | "phone" | "links";

export function ProfileScreen({ me, token, notify, onProfile, onBack }: Common & { onProfile: (profile: Profile) => void; onBack: () => void }) {
  const [uploading, setUploading] = useState<"avatar" | "cover" | null>(null);
  const [part, setPart] = useState<Part | null>(null);
  const { profile } = me;
  useEffect(() => { const subscription = BackHandler.addEventListener("hardwareBackPress", () => { if (part) setPart(null); else onBack(); return true; }); return () => subscription.remove(); }, [part, onBack]);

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

  const line = (icon: IconName, title: string, key: Part, value: string | null | undefined, missing: string) => <Row icon={icon} title={title} text={value || missing} textColor={value ? undefined : colors.accent} onPress={() => setPart(key)} />;
  return (
    <View style={{ flex: 1 }}>
      <Header title="الملف الشخصي" onBack={onBack} />
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <Pressable accessibilityRole="button" accessibilityLabel="تغيير الصورة الشخصية" onPress={() => { void change("avatar"); }} style={{ alignSelf: "center", marginVertical: 22 }}>
          <Avatar name={profile.displayName} path={profile.avatarUrl} token={token} size={156} />
          <View style={styles.camera}>{uploading === "avatar" ? <ActivityIndicator color={colors.onAccent} /> : <Ionicons name="camera-outline" size={24} color={colors.onAccent} />}</View>
        </Pressable>
        {line("person-outline", "الاسم", "name", profile.displayName, "")}
        {line("information-circle-outline", "حول", "bio", profile.bio, "اكتب نبذة عنك")}
        {line("at-outline", "اسم المستخدم", "username", profile.username, "")}
        {line("call-outline", "الهاتف", "phone", profile.phone && `\u2066${profile.phone}\u2069`, "إضافة رقم الهاتف")}
        {line("link-outline", "روابط", "links", profile.links?.map(url => networkOf(url).label).join("، "), "إضافة روابط")}
        <Row icon="image-outline" title="صورة الغلاف" text={uploading === "cover" ? "جارٍ الرفع…" : profile.coverUrl ? "اضغط لتغييرها" : "إضافة غلاف"} textColor={profile.coverUrl ? undefined : colors.accent} onPress={() => { void change("cover"); }} />
        {profile.coverUrl?.startsWith("/media/") && <Image source={mediaSource(profile.coverUrl, token)} style={styles.cover} />}
      </ScrollView>
      {part && <Slide key={part}><EditProfileScreen part={part} me={me} token={token} onProfile={onProfile} onBack={() => setPart(null)} /></Slide>}
    </View>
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

const PART: Record<Part, string> = { name: "الاسم", bio: "حول", username: "اسم المستخدم", phone: "الهاتف", links: "روابط" };

function EditProfileScreen({ part, me, token, onProfile, onBack }: Omit<Common, "notify"> & { part: Part; onProfile: (profile: Profile) => void; onBack: () => void }) {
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
      <Header title={PART[part]} onBack={onBack} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 8 }}>
        {part === "name" && <TextInput autoFocus accessibilityLabel="الاسم الظاهر" value={name} onChangeText={setName} maxLength={60} style={shared.input} />}
        {part === "username" && <UsernameField value={username} onChange={setUsername} current={me.profile.username} />}
        {part === "bio" && <TextInput autoFocus accessibilityLabel="النبذة" value={bio} onChangeText={setBio} maxLength={160} multiline style={[shared.input, { minHeight: 96, textAlignVertical: "top" }]} />}
        {part === "phone" && <>
        <TextInput autoFocus accessibilityLabel="رقم الهاتف" value={phone} onChangeText={setPhone} maxLength={20} keyboardType="phone-pad" placeholder="+90 5xx xxx xx xx" placeholderTextColor={colors.muted} style={shared.input} />
        <T style={{ color: colors.muted, fontSize: 12 }}>يظهر لمن راسلتهم، ويمكنك إخفاؤه من الخصوصية.</T>
        </>}
        {part === "links" && links.map((link, index) => {
          const { icon, color, label } = network(link.network);
          return (
            <View key={index} style={[shared.row, { gap: 8 }]}>
              <Ionicons name={icon} size={24} color={color} accessibilityLabel={label} />
              <TextInput accessibilityLabel={label} value={link.value} onChangeText={value => setLinks(current => current.map((item, i) => i === index ? { ...item, value } : item))} maxLength={190} keyboardType={link.network === "site" ? "url" : "default"} autoCapitalize="none" autoCorrect={false} placeholder={link.network === "site" ? "example.com" : `اسمك على ${label}`} placeholderTextColor={colors.muted} style={[shared.input, { flex: 1, textAlign: link.value || link.network === "site" ? "left" : "right" }]} />
              <IconButton name="close" label={`حذف ${label}`} color={colors.muted} onPress={() => setLinks(current => current.filter((_, i) => i !== index))} />
            </View>
          );
        })}
        {part === "links" && links.length < 5 && <Button title="إضافة رابط" outline icon="add" onPress={() => setChoosing(true)} />}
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
  camera: { position: "absolute", bottom: 0, start: 0, width: 48, height: 48, borderRadius: 24, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  links: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 10, marginTop: 12 },
  linkIcon: { minWidth: 46, height: 46, paddingHorizontal: 12, borderRadius: 23, flexDirection: "row", gap: 7, alignItems: "center", justifyContent: "center", backgroundColor: colors.raised, borderWidth: 1, borderColor: colors.line },
  scrim: { flex: 1, justifyContent: "center", padding: 26, backgroundColor: "rgba(0,0,0,0.6)" },
  networks: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 14, padding: 18 },
});
