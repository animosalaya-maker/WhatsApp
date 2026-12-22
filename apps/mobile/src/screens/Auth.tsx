import React, { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { api, errorMessage } from "../api";
import { Ionicons } from "@expo/vector-icons";
import { GOOGLE_CLIENT_ID } from "../config";
import { requestGoogleToken } from "../google";
import { LogoStack } from "../components/Logo";
import { Button, Chip, IconButton, T } from "../components/ui";
import { UsernameField } from "../components/UsernameField";
import { colors, fonts, shared } from "../theme";
import { isUsername, Profile } from "../types";

export function AuthScreen({ onSignedIn }: { onSignedIn: (token: string) => Promise<void> }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState("");
  const device = { deviceName: "WASL Mobile", deviceType: Platform.OS.toUpperCase() };
  const select = (next: typeof mode) => { setMode(next); setError(""); };

  async function google() {
    if (busy || googleBusy) return;
    setGoogleBusy(true); setError("");
    try {
      const idToken = await requestGoogleToken();
      if (idToken) {
        const data = await api<{ session: { token: string } }>("/auth/google", undefined, { method: "POST", body: JSON.stringify({ idToken, ...device }) });
        await onSignedIn(data.session.token);
        return;
      }
    } catch (e) { setError(errorMessage(e, "تعذّر الدخول عبر Google")); }
    setGoogleBusy(false);
  }

  async function submit() {
    if (busy || googleBusy) return;
    if (mode === "register" && displayName.trim().length < 2) return setError("اكتب الاسم الظاهر (حرفان على الأقل).");
    if (mode === "register" && !isUsername(username)) return setError("اختر معرّفاً شخصياً من 5 إلى 24 حرفاً إنجليزياً أو رقماً.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("اكتب بريداً إلكترونياً صحيحاً.");
    if (password.length < 10) return setError("كلمة المرور يجب أن تكون 10 أحرف على الأقل.");
    setBusy(true); setError("");
    try {
      const data = await api<{ session: { token: string } }>(mode === "register" ? "/auth/register" : "/auth/login", undefined, {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), password, ...(mode === "register" ? { displayName: displayName.trim(), username } : {}), ...device }),
      });
      await onSignedIn(data.session.token);
    } catch (e) { setError(errorMessage(e, "فشل تسجيل الدخول")); setBusy(false); }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <LogoStack size={118} />
        <T style={styles.welcome}>مرحباً بك في وصل</T>
        {!!GOOGLE_CLIENT_ID && <>
          <Pressable accessibilityRole="button" onPress={() => { void google(); }} disabled={googleBusy || busy} style={({ pressed }) => [styles.google, pressed && { opacity: 0.75 }]}>
            {googleBusy ? <ActivityIndicator color="#4285f4" /> : <><Ionicons name="logo-google" size={21} color="#4285f4" /><T style={styles.googleText}>تسجيل الدخول عبر Google</T></>}
          </Pressable>
          <T style={styles.or}>أو بالبريد الإلكتروني</T>
        </>}
        <View style={styles.modes}>
          <Chip title="تسجيل الدخول" active={mode === "login"} onPress={() => select("login")} />
          <Chip title="حساب جديد" active={mode === "register"} onPress={() => select("register")} />
        </View>
        {mode === "register" && <TextInput accessibilityLabel="الاسم الظاهر" value={displayName} onChangeText={setDisplayName} maxLength={60} autoComplete="name" placeholder="الاسم الظاهر" placeholderTextColor={colors.muted} style={shared.input} />}
        {mode === "register" && <UsernameField value={username} onChange={setUsername} />}
        <TextInput accessibilityLabel="البريد الإلكتروني" value={email} onChangeText={setEmail} placeholder="البريد الإلكتروني" placeholderTextColor={colors.muted} autoCapitalize="none" autoCorrect={false} autoComplete="email" keyboardType="email-address" style={shared.input} />
        <View>
          <TextInput accessibilityLabel="كلمة المرور" value={password} onChangeText={setPassword} maxLength={128} placeholder="كلمة المرور (10 أحرف على الأقل)" placeholderTextColor={colors.muted} secureTextEntry={!visible}
            autoCapitalize="none" autoCorrect={false} autoComplete={mode === "register" ? "new-password" : "current-password"} onSubmitEditing={submit} style={[shared.input, { paddingEnd: 52 }]} />
          <IconButton name={visible ? "eye-off-outline" : "eye-outline"} label={visible ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"} color={colors.muted} onPress={() => setVisible(value => !value)} style={styles.eye} />
        </View>
        {!!error && <T accessibilityLiveRegion="polite" style={{ color: colors.danger }}>{error}</T>}
        <Button title={mode === "login" ? "دخول" : "إنشاء الحساب"} onPress={submit} busy={busy} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** For accounts created before usernames existed. */
export function ChooseUsernameScreen({ token, onProfile, onLogout }: { token: string; onProfile: (profile: Profile) => void; onLogout: () => void }) {
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    setBusy(true); setError("");
    try { onProfile(await api<Profile>("/me/profile", token, { method: "PATCH", body: JSON.stringify({ username }) })); }
    catch (e) { setError(errorMessage(e, "تعذّر حفظ المعرّف")); setBusy(false); }
  }
  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <LogoStack size={96} />
        <T style={styles.welcome}>اختر معرّفك الشخصي</T>
        <UsernameField value={username} onChange={setUsername} />
        {!!error && <T accessibilityLiveRegion="polite" style={{ color: colors.danger }}>{error}</T>}
        <Button title="حفظ ومتابعة" busy={busy} disabled={!isUsername(username)} onPress={() => { void save(); }} />
        <Button title="تسجيل الخروج" outline onPress={onLogout} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, justifyContent: "center", padding: 24, gap: 14 },
  welcome: { fontFamily: fonts.bold, fontSize: 20, textAlign: "center", marginVertical: 8 },
  google: { minHeight: 52, borderRadius: 14, backgroundColor: "#ffffff", flexDirection: "row", gap: 12, alignItems: "center", justifyContent: "center" },
  googleText: { fontFamily: fonts.bold, color: "#1f1f1f", fontSize: 15 },
  or: { textAlign: "center", color: colors.muted, fontSize: 12 },
  modes: { flexDirection: "row", justifyContent: "center", gap: 10 },
  eye: { position: "absolute", end: 4, top: 3 },
});
