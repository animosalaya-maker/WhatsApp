import React, { ReactNode, useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, BackHandler, Image, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, Share, StyleSheet, Switch, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as LocalAuthentication from "expo-local-authentication";
import { api, errorMessage } from "../api";
import { Slide } from "../components/Motion";
import { Row as LineRow } from "../components/Row";
import { Avatar, Button, Chip, Header, IconButton, IconName, mediaSource, T, Verified } from "../components/ui";
import { calendarDate, clock, fileSize } from "../format";
import { shortUrl } from "../links";
import { LinkIcons } from "./Profile";
import { clearTemporary, MESSAGE_SIZE, setPrefs, temporarySize, usePrefs } from "../store";
import { colors, fonts, shared } from "../theme";
import { Account, BadgeRequest, BlockedUser, DeviceSession, handle, inviteText, Me, PrivacySettings, Visibility } from "../types";

const { version } = require("../../app.json").expo as { version: string };
type Page = "account" | "email" | "password" | "delete" | "badge" | "requests" | "privacy" | "blocked" | "security" | "devices" | "alerts" | "chats" | "storage" | "help";
type Common = { me: Me; token: string; notify: (message: string) => void };

export type SettingsPage = Page | "profile" | "reels";
const LIST: { page: SettingsPage; icon: IconName; title: string; text?: string; owner?: boolean }[] = [
  { page: "devices", icon: "laptop-outline", title: "الأجهزة المرتبطة", text: "أين حسابك مفتوح الآن" },
  { page: "account", icon: "key-outline", title: "الحساب", text: "الإيميل، كلمة السر، حذف الحساب" },
  { page: "privacy", icon: "lock-closed-outline", title: "الخصوصية", text: "الحسابات المحظورة، من يتصل بي، آخر ظهور" },
  { page: "security", icon: "shield-checkmark-outline", title: "الأمان", text: "قفل التطبيق بالبصمة" },
  { page: "badge", icon: "checkmark-circle-outline", title: "توثيق الحساب", text: "الشارة الزرقاء" },
  { page: "requests", icon: "ribbon-outline", title: "طلبات التوثيق", text: "تظهر لك وحدك، مالك التطبيق", owner: true },
  { page: "reels", icon: "film-outline", title: "مقاطعي", text: "الريلز والمتابعون" },
  { page: "chats", icon: "chatbubbles-outline", title: "الدردشات", text: "حجم الخط" },
  { page: "alerts", icon: "notifications-outline", title: "الإشعارات", text: "نغمة المكالمات والاهتزاز" },
  { page: "storage", icon: "pie-chart-outline", title: "التخزين", text: "الملفات المؤقتة" },
  { page: "help", icon: "help-circle-outline", title: "المساعدة", text: `أسئلة شائعة، النسخة ${version}` },
];

/** The last tab: who I am and every setting below it. */
export function MeScreen({ me, token, notify, onOpen, onLogout }: Common & { onOpen: (page: SettingsPage) => void; onLogout: () => void }) {
  const { profile } = me;
  const { lock, tipClosed } = usePrefs();
  const [query, setQuery] = useState<string | null>(null);
  const share = () => { void Share.share({ message: inviteText(profile.username ?? "") }); };
  const rows = LIST.filter(item => (!item.owner || me.owner) && (!query?.trim() || `${item.title} ${item.text ?? ""}`.includes(query.trim())));
  return (
    <View style={{ flex: 1 }}>
      <View style={styles.top}>
        <View style={{ flex: 1 }}>{query !== null && <TextInput autoFocus accessibilityLabel="بحث في الإعدادات" value={query} onChangeText={setQuery} placeholder="ابحث في الإعدادات" placeholderTextColor={colors.muted} style={[shared.input, { minHeight: 42 }]} />}</View>
        <IconButton name={query === null ? "search" : "close"} label={query === null ? "بحث" : "إغلاق البحث"} onPress={() => setQuery(query === null ? "" : null)} />
        <IconButton name="share-social-outline" label="مشاركة المعرّف" onPress={share} />
        <IconButton name="pencil" label="تعديل الملف الشخصي" onPress={() => onOpen("profile")} />
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 30 }}>
        {query === null && <>
          {profile.coverUrl?.startsWith("/media/") && <Image source={mediaSource(profile.coverUrl, token)} style={{ position: "absolute", top: 0, start: 0, end: 0, height: 92, opacity: 0.55, backgroundColor: colors.raised }} />}
          <Pressable accessibilityRole="button" accessibilityLabel="فتح الملف الشخصي" onPress={() => onOpen("profile")} style={{ alignItems: "center", paddingHorizontal: 24, paddingBottom: 14, paddingTop: profile.coverUrl ? 26 : 0 }}>
            <Avatar name={profile.displayName} path={profile.avatarUrl} token={token} size={112} />
            <View style={[shared.row, { gap: 6, marginTop: 8 }]}><T style={{ fontFamily: fonts.bold, fontSize: 24, lineHeight: 38 }}>{profile.displayName}</T>{!!profile.verifiedAt && <Verified size={21} />}</View>
            <T style={{ color: colors.muted, fontSize: 16 }}>{handle(profile.username ?? "")}</T>
            {!!profile.bio && <T style={{ textAlign: "center" }}>{profile.bio}</T>}
          </Pressable>
          <LinkIcons links={profile.links ?? []} notify={notify} />
          {!lock && !tipClosed && <View style={styles.tip}><Ionicons name="finger-print" size={30} color={colors.accent} /><Pressable accessibilityRole="button" onPress={() => onOpen("security")} style={{ flex: 1 }}><T style={{ fontFamily: fonts.bold }}>حماية حسابك</T><T>اقفل وصل ببصمتك أو رمز هاتفك. <T style={{ color: colors.accent, fontFamily: fonts.bold }}>تفعيل القفل</T></T></Pressable><IconButton name="close" size={19} label="إغلاق" onPress={() => setPrefs({ tipClosed: true })} /></View>}
        </>}
        <View style={{ height: 8 }} />
        {rows.map(item => <LineRow key={item.page} icon={item.icon} title={item.title} text={item.text} onPress={() => onOpen(item.page)} />)}
        {!query?.trim() && <>
          <LineRow icon="people-outline" title="دعوة صديق" onPress={share} />
          <LineRow icon="log-out-outline" title="تسجيل الخروج" danger onPress={() => Alert.alert("تسجيل الخروج؟", undefined, [{ text: "إلغاء", style: "cancel" }, { text: "خروج", style: "destructive", onPress: onLogout }])} />
        </>}
      </ScrollView>
    </View>
  );
}

/** One settings page with the pages it leads to. */
export function SettingsPages({ first, me, token, notify, onBack, onDeleted, onChanged }: Common & { first: Page; onBack: () => void; onDeleted: () => void; onChanged: () => void }) {
  const [path, setPath] = useState<Page[]>([first]);
  const page = path[path.length - 1];
  const go = (next: Page) => setPath(list => [...list, next]);
  const back = useCallback(() => { if (path.length > 1) setPath(list => list.slice(0, -1)); else onBack(); }, [path.length, onBack]);
  useEffect(() => { const subscription = BackHandler.addEventListener("hardwareBackPress", () => { back(); return true; }); return () => subscription.remove(); }, [back]);
  const common = { me, token, notify, back };

  return (
    <View style={{ flex: 1 }}>
      {page && <Slide key={page}>
        {page === "account" ? <AccountPage {...common} go={go} />
          : page === "email" ? <EmailPage {...common} /> : page === "password" ? <PasswordPage {...common} />
          : page === "delete" ? <DeletePage {...common} onDeleted={onDeleted} />
          : page === "badge" ? <BadgePage {...common} /> : page === "requests" ? <RequestsPage {...common} />
          : page === "privacy" ? <PrivacyPage {...common} go={go} /> : page === "blocked" ? <BlockedPage {...common} onChanged={onChanged} />
          : page === "security" ? <SecurityPage {...common} go={go} /> : page === "devices" ? <DevicesPage {...common} />
          : page === "alerts" ? <AlertsPage {...common} /> : page === "chats" ? <ChatsPage {...common} />
          : page === "storage" ? <StoragePage {...common} /> : <HelpPage {...common} />}
      </Slide>}
    </View>
  );
}

type PageProps = Common & { back: () => void };

function Group({ title, children }: { title?: string; children: ReactNode }) {
  return <View style={{ gap: 8 }}>{!!title && <T style={styles.section}>{title}</T>}<View style={[shared.card, { overflow: "hidden" }]}>{children}</View></View>;
}
function Row({ icon, title, text, value, danger, onPress, children }: { icon?: IconName; title: string; text?: string; value?: string; danger?: boolean; onPress?: () => void; children?: ReactNode }) {
  return (
    <Pressable accessibilityRole={onPress ? "button" : undefined} disabled={!onPress} onPress={onPress} android_ripple={{ color: colors.raised }} style={styles.row}>
      {icon && <Ionicons name={icon} size={23} color={danger ? colors.danger : colors.accent} />}
      <View style={{ flex: 1 }}><T style={{ fontFamily: fonts.medium, fontSize: 15, color: danger ? colors.danger : colors.text }}>{title}</T>{!!text && <T style={styles.hint}>{text}</T>}</View>
      {!!value && <T numberOfLines={1} style={{ color: colors.muted, fontSize: 13, maxWidth: "50%" }}>{value}</T>}
      {children ?? (onPress && <Ionicons name="chevron-back" size={17} color={colors.muted} />)}
    </Pressable>
  );
}
function Toggle({ icon, title, text, value, onChange }: { icon?: IconName; title: string; text?: string; value: boolean; onChange: (value: boolean) => void }) {
  return <Row icon={icon} title={title} text={text}><Switch accessibilityLabel={title} value={value} onValueChange={onChange} trackColor={{ true: colors.accentDark, false: colors.line }} thumbColor={value ? colors.accent : colors.muted} /></Row>;
}
function Shell({ title, back, children }: { title: string; back: () => void; children: ReactNode }) {
  return <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}><Header title={title} onBack={back} /><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.page}>{children}</ScrollView></KeyboardAvoidingView>;
}
function Field({ label, secret, ...props }: { label: string; secret?: boolean } & React.ComponentProps<typeof TextInput>) {
  return <View style={{ gap: 6 }}><T>{label}</T><TextInput accessibilityLabel={label} placeholderTextColor={colors.muted} {...(secret ? { secureTextEntry: true, autoCapitalize: "none" as const, autoCorrect: false, maxLength: 128 } : {})} {...props} style={[shared.input, props.style]} /></View>;
}
const Problem = ({ text }: { text: string }) => (text ? <T style={{ color: colors.danger }}>{text}</T> : null);

/** Loads something for a page and offers another try when that fails. */
function useLoaded<Value>(path: string, token: string, notify: (message: string) => void) {
  const [value, setValue] = useState<Value | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try { setValue(await api<Value>(path, token)); } catch (e) { setFailed(true); notify(errorMessage(e, "تعذّر التحميل")); }
  }, [path, token, notify]);
  useEffect(() => { void load(); }, [load]);
  const waiting = value === null ? (failed ? <Button title="إعادة المحاولة" outline onPress={() => { void load(); }} /> : <ActivityIndicator color={colors.accent} style={{ padding: 30 }} />) : null;
  return { value, setValue, load, waiting };
}
/** One request at a time, with its error shown in the form. */
function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (action: () => Promise<void>, fallback: string) => { setBusy(true); setError(""); try { await action(); } catch (e) { setError(errorMessage(e, fallback)); } finally { setBusy(false); } };
  return { busy, error, run };
}

function AccountPage({ me, token, notify, back, go }: PageProps & { go: (page: Page) => void }) {
  const { value, waiting } = useLoaded<Account>("/account", token, notify);
  return <Shell title="الحساب" back={back}>{waiting ?? <>
    <Group>
      <Row icon="at-outline" title="المعرّف" value={handle(me.profile.username ?? "")} />
      {value!.email && <Row icon="mail-outline" title="الإيميل" value={value!.email} onPress={value!.hasPassword ? () => go("email") : undefined} />}
      {value!.google && <Row icon="logo-google" title="الدخول عبر Google" value="مفعّل" />}
      {value!.hasPassword && <Row icon="key-outline" title="تغيير كلمة السر" onPress={() => go("password")} />}
      <Row icon="calendar-outline" title="تاريخ الانضمام" value={calendarDate(value!.createdAt)} />
    </Group>
    <Group><Row icon="trash-outline" title="حذف الحساب" text="يحذف رسائلك وصورك ومقاطعك نهائياً" danger onPress={() => go("delete")} /></Group>
  </>}</Shell>;
}

function EmailPage({ token, notify, back }: PageProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const { busy, error, run } = useAction();
  return <Shell title="تغيير الإيميل" back={back}>
    <Field label="الإيميل الجديد" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={200} style={{ textAlign: "left" }} />
    <Field label="كلمة السر" secret value={password} onChangeText={setPassword} />
    <T style={styles.hint}>ستدخل إلى حسابك بالإيميل الجديد.</T>
    <Problem text={error} />
    <Button title="حفظ" busy={busy} disabled={!/^\S+@\S+\.\S+$/.test(email.trim()) || !password} onPress={() => { void run(async () => { await api("/account/email", token, { method: "POST", body: JSON.stringify({ email: email.trim(), password }) }); notify("تم تغيير الإيميل."); back(); }, "تعذّر تغيير الإيميل"); }} />
  </Shell>;
}

function PasswordPage({ token, notify, back }: PageProps) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const { busy, error, run } = useAction();
  return <Shell title="تغيير كلمة السر" back={back}>
    <Field label="كلمة السر الحالية" secret value={current} onChangeText={setCurrent} />
    <Field label="كلمة السر الجديدة (10 أحرف على الأقل)" secret value={next} onChangeText={setNext} />
    <Field label="تأكيد كلمة السر الجديدة" secret value={again} onChangeText={setAgain} />
    <T style={styles.hint}>سيتم تسجيل الخروج من أجهزتك الأخرى.</T>
    <Problem text={error || (again && next !== again ? "كلمتا السر غير متطابقتين." : "")} />
    <Button title="حفظ" busy={busy} disabled={!current || next.length < 10 || next !== again} onPress={() => { void run(async () => { await api("/account/password", token, { method: "POST", body: JSON.stringify({ current, next }) }); notify("تم تغيير كلمة السر."); back(); }, "تعذّر تغيير كلمة السر"); }} />
  </Shell>;
}

function DeletePage({ me, token, notify, back, onDeleted }: PageProps & { onDeleted: () => void }) {
  const { value, waiting } = useLoaded<Account>("/account", token, notify);
  const [text, setText] = useState("");
  const { busy, error, run } = useAction();
  const remove = () => Alert.alert("حذف الحساب نهائياً؟", "لا يمكن استرجاعه بعد الحذف.", [{ text: "إلغاء", style: "cancel" }, { text: "حذف نهائي", style: "destructive", onPress: () => { void run(async () => {
    await api("/account", token, { method: "DELETE", body: JSON.stringify(value?.hasPassword ? { password: text } : { username: text }) });
    onDeleted();
  }, "تعذّر حذف الحساب"); } }]);
  return <Shell title="حذف الحساب" back={back}>{waiting ?? <>
    <View style={[shared.card, { padding: 16, gap: 8, borderColor: colors.danger }]}>
      <T style={{ fontFamily: fonts.bold, color: colors.danger }}>سيُحذف نهائياً:</T>
      {["ملفك الشخصي ومعرّفك", "كل رسائلك وصورك عند الطرفين", "حالاتك ومقاطع الريلز والتعليقات", "سجل مكالماتك"].map(line => <T key={line}>• {line}</T>)}
    </View>
    {value!.hasPassword ? <Field label="كلمة السر للتأكيد" secret value={text} onChangeText={setText} />
      : <Field label={`اكتب معرّفك للتأكيد: ${handle(me.profile.username ?? "")}`} value={text} onChangeText={setText} autoCapitalize="none" autoCorrect={false} style={{ textAlign: "left" }} />}
    <Problem text={error} />
    <Button title="حذف حسابي" danger outline icon="trash-outline" busy={busy} disabled={!text.trim()} onPress={remove} />
  </>}</Shell>;
}

const CATEGORIES: Record<string, string> = { PERSON: "شخصي", CREATOR: "صانع محتوى", BUSINESS: "شركة أو متجر", ORGANIZATION: "مؤسسة" };

function BadgePage({ token, notify, back }: PageProps) {
  const { value, waiting, load } = useLoaded<Account>("/account", token, notify);
  const [fullName, setFullName] = useState("");
  const [category, setCategory] = useState("PERSON");
  const [details, setDetails] = useState("");
  const { busy, error, run } = useAction();
  const state = value?.verified ? "done" : value?.verification?.status === "PENDING" ? "waiting" : "form";
  return <Shell title="توثيق الحساب" back={back}>
    <View style={{ alignItems: "center", gap: 6, paddingVertical: 10 }}><Verified size={62} />
      <T style={{ fontFamily: fonts.bold, fontSize: 19 }}>{state === "done" ? "حسابك موثّق" : state === "waiting" ? "طلبك قيد المراجعة" : "احصل على الشارة الزرقاء"}</T>
      <T style={{ color: colors.muted, textAlign: "center" }}>{state === "done" ? "تظهر الشارة بجانب اسمك في كل التطبيق." : state === "waiting" ? `أُرسل في ${calendarDate(value!.verification!.createdAt)}. ستظهر الشارة بجانب اسمك عند الموافقة.` : "تؤكد للناس أن الحساب لصاحبه الحقيقي. تراجع إدارة وصل كل طلب."}</T>
    </View>
    {waiting ?? (state === "form" && <>
      {value!.verification?.status === "REJECTED" && <T style={{ color: colors.danger, textAlign: "center" }}>لم يُقبل طلبك السابق. تقدر تطلب من جديد بعد 30 يوماً من الرد.</T>}
      <Field label="الاسم الكامل أو اسم الجهة" value={fullName} onChangeText={setFullName} maxLength={80} />
      <T>نوع الحساب</T>
      <View style={styles.wrap}>{Object.entries(CATEGORIES).map(([key, title]) => <Chip key={key} title={title} active={category === key} onPress={() => setCategory(key)} />)}</View>
      <Field label="كيف نتأكد منك؟ (روابط حساباتك المعروفة)" value={details} onChangeText={setDetails} multiline maxLength={500} style={{ minHeight: 100, textAlignVertical: "top" }} />
      <T style={styles.hint}>لا ترسل صورة هوية أو جواز سفر.</T>
      <Problem text={error} />
      <Button title="إرسال الطلب" busy={busy} disabled={fullName.trim().length < 3} onPress={() => { void run(async () => { await api("/account/badge", token, { method: "POST", body: JSON.stringify({ fullName: fullName.trim(), category, details: details.trim() }) }); await load(); }, "تعذّر إرسال الطلب"); }} />
    </>)}
  </Shell>;
}

function RequestsPage({ token, notify, back }: PageProps) {
  const { value, waiting, load } = useLoaded<BadgeRequest[]>("/account/badge/requests", token, notify);
  const [busy, setBusy] = useState("");
  const review = (item: BadgeRequest, status: "APPROVED" | "REJECTED") => Alert.alert(status === "APPROVED" ? `توثيق ${item.fullName}؟` : `رفض طلب ${item.fullName}؟`, undefined, [{ text: "إلغاء", style: "cancel" }, { text: status === "APPROVED" ? "توثيق" : "رفض", onPress: async () => {
    setBusy(item.id);
    try { await api(`/account/badge/requests/${item.id}`, token, { method: "POST", body: JSON.stringify({ status }) }); await load(); } catch (e) { notify(errorMessage(e, "تعذّر حفظ القرار")); }
    finally { setBusy(""); }
  } }]);
  return <Shell title="طلبات التوثيق" back={back}>{waiting ?? (!value!.length ? <T style={{ color: colors.muted, textAlign: "center", padding: 30 }}>لا توجد طلبات الآن.</T> : value!.map(item => (
    <View key={item.id} style={[shared.card, { padding: 14, gap: 10 }]}>
      <View style={[shared.row, { gap: 12 }]}><Avatar name={item.displayName ?? item.fullName} path={item.avatarUrl} token={token} size={50} /><View style={{ flex: 1 }}><T style={{ fontFamily: fonts.bold }}>{item.displayName}</T><T style={{ color: colors.accent, fontSize: 13 }}>{handle(item.username ?? "")}</T></View></View>
      <T>الاسم: {item.fullName} · {CATEGORIES[item.category] ?? item.category}</T>
      {!!item.details && <T selectable>{item.details}</T>}
      {item.links?.map(url => <Pressable key={url} accessibilityRole="link" onPress={() => { void Linking.openURL(url).catch(() => notify("تعذّر فتح الرابط.")); }}><T style={{ color: colors.accent }}>{`\u2066${shortUrl(url)}\u2069`}</T></Pressable>)}
      <T style={styles.hint}>{item.followers} متابِع · {item.reels} ريلز · انضم في {calendarDate(item.joinedAt)}</T>
      <View style={{ flexDirection: "row", gap: 10 }}><View style={{ flex: 1 }}><Button title="توثيق" busy={busy === item.id} onPress={() => review(item, "APPROVED")} /></View><View style={{ flex: 1 }}><Button title="رفض" outline danger disabled={busy === item.id} onPress={() => review(item, "REJECTED")} /></View></View>
    </View>
  )))}</Shell>;
}

type Field = "lastSeenVisibility" | "profileVisibility" | "aboutVisibility" | "phoneVisibility" | "callVisibility" | "statusVisibility";
const FIELDS: { field: Field; title: string; icon: IconName; group: "see" | "reach"; written?: boolean; options?: Visibility[] }[] = [
  { field: "lastSeenVisibility", title: "آخر ظهور ومتصل الآن", icon: "time-outline", group: "see" },
  { field: "profileVisibility", title: "الصورة والاسم", icon: "image-outline", group: "see" },
  { field: "aboutVisibility", title: "النبذة والروابط", icon: "link-outline", group: "see" },
  { field: "phoneVisibility", title: "رقم الهاتف", icon: "phone-portrait-outline", group: "see", written: true },
  { field: "statusVisibility", title: "الحالة", icon: "aperture-outline", group: "see", written: true, options: ["CONTACTS", "NOBODY"] },
  { field: "callVisibility", title: "من يقدر يتصل بي", icon: "call-outline", group: "reach", written: true },
];
const visibilityName = (value: Visibility, written?: boolean) => (value === "EVERYONE" ? "الجميع" : value === "NOBODY" ? "لا أحد" : written ? "من راسلتهم" : "جهات الاتصال");

function PrivacyPage({ token, notify, back, go }: PageProps & { go: (page: Page) => void }) {
  const { value, setValue, waiting } = useLoaded<PrivacySettings>("/safety/privacy", token, notify);
  const [open, setOpen] = useState<(typeof FIELDS)[number] | null>(null);
  async function save(patch: Partial<PrivacySettings>) {
    const previous = value;
    setValue(current => current && { ...current, ...patch });
    try { setValue(await api<PrivacySettings>("/safety/privacy", token, { method: "PATCH", body: JSON.stringify(patch) })); } catch (e) { setValue(previous); notify(errorMessage(e, "تعذّر حفظ الإعداد")); }
  }
  const rows = (group: string) => FIELDS.filter(item => item.group === group).map(item => <Row key={item.field} icon={item.icon} title={item.title} value={visibilityName(value![item.field], item.written)} onPress={() => setOpen(item)} />);
  return <Shell title="الخصوصية" back={back}>{waiting ?? <>
    <Group title="من يرى معلوماتي">{rows("see")}</Group>
    <Group title="التواصل">{rows("reach")}<Toggle icon="checkmark-done-outline" title="مؤشرات القراءة" text="إذا أوقفتها، لا يعرف الناس أنك قرأت رسائلهم" value={value!.readReceipts} onChange={readReceipts => { void save({ readReceipts }); }} /><Row icon="ban-outline" title="المحظورون" onPress={() => go("blocked")} /></Group>
    <T style={styles.hint}>الريلز ظاهرة لكل مستخدمي وصل ما عدا من تحظرهم.</T>
    <Modal visible={!!open} transparent animationType="fade" onRequestClose={() => setOpen(null)}>
      <Pressable accessibilityLabel="إغلاق" style={styles.scrim} onPress={() => setOpen(null)}>{open && <View style={[shared.card, styles.dialog]}>
        <T style={{ fontFamily: fonts.bold, fontSize: 17, padding: 14 }}>{open.title}</T>
        {(open.options ?? (["EVERYONE", "CONTACTS", "NOBODY"] as Visibility[])).map(option => <Row key={option} title={visibilityName(option, open.written)} onPress={() => { setOpen(null); void save({ [open.field]: option }); }}><Ionicons name={value![open.field] === option ? "radio-button-on" : "radio-button-off"} size={21} color={colors.accent} /></Row>)}
      </View>}</Pressable>
    </Modal>
  </>}</Shell>;
}

function BlockedPage({ token, notify, back, onChanged }: PageProps & { onChanged: () => void }) {
  const { value, waiting, load } = useLoaded<BlockedUser[]>("/safety/blocks", token, notify);
  const unblock = async (waslId: string) => { try { await api(`/safety/blocks/${waslId}`, token, { method: "DELETE" }); await load(); onChanged(); } catch (e) { notify(errorMessage(e, "تعذّر إلغاء الحظر")); } };
  return <Shell title="المحظورون" back={back}>{waiting ?? (value!.length ? <Group>{value!.map(({ blocked }) => <Row key={blocked.waslId} title={blocked.profile?.displayName || "مستخدم"}><Pressable accessibilityRole="button" hitSlop={12} onPress={() => { void unblock(blocked.waslId); }}><T style={{ color: colors.accent }}>إلغاء الحظر</T></Pressable></Row>)}</Group> : <T style={{ color: colors.muted, textAlign: "center", padding: 30 }}>لا يوجد محظورون.</T>)}</Shell>;
}

function SecurityPage({ notify, back, go }: PageProps & { go: (page: Page) => void }) {
  const { lock } = usePrefs();
  async function change(value: boolean) {
    try {
      if (value && (await LocalAuthentication.getEnrolledLevelAsync()) === LocalAuthentication.SecurityLevel.NONE) return notify("فعّل بصمة أو رمز قفل لهاتفك أولاً.");
      // Also when turning it off: someone holding an open phone must not remove the lock.
      const result = await LocalAuthentication.authenticateAsync({ promptMessage: "تأكيد هويتك", cancelLabel: "إلغاء" });
      if (result.success) setPrefs({ lock: value });
    } catch { notify("تعذّر استخدام قفل الهاتف."); }
  }
  return <Shell title="الأمان" back={back}><Group>
    <Toggle icon="finger-print-outline" title="قفل التطبيق" text="يفتح ببصمتك أو رمز هاتفك" value={lock} onChange={value => { void change(value); }} />
    <Row icon="laptop-outline" title="الأجهزة المرتبطة" text="أين حسابك مفتوح الآن" onPress={() => go("devices")} />
  </Group></Shell>;
}

function DevicesPage({ token, notify, back }: PageProps) {
  const { value, waiting, load } = useLoaded<DeviceSession[]>("/sessions", token, notify);
  const end = async (id: string) => { try { await api(`/sessions/${id}`, token, { method: "DELETE" }); await load(); } catch (e) { notify(errorMessage(e, "تعذّر إنهاء الجلسة")); } };
  return <Shell title="الأجهزة المرتبطة" back={back}>{waiting ?? <Group>{value!.map(item => <Row key={item.id} icon={item.deviceType === "WEB" ? "desktop-outline" : "phone-portrait-outline"} title={`${item.deviceName || "جهاز"}${item.isCurrent ? " · هذا الجهاز" : ""}`} text={`آخر نشاط ${calendarDate(item.lastSeenAt)} ${clock(item.lastSeenAt)}`}>{item.isCurrent ? <View /> : <Pressable accessibilityRole="button" hitSlop={12} onPress={() => { void end(item.id); }}><T style={{ color: colors.danger }}>إنهاء</T></Pressable>}</Row>)}</Group>}<T style={styles.hint}>إذا رأيت جهازاً لا تعرفه، أنهِ جلسته وغيّر كلمة السر.</T></Shell>;
}

function AlertsPage({ back }: PageProps) {
  const { ringtone, vibration } = usePrefs();
  return <Shell title="الرنين والإشعارات" back={back}>
    <Group title="المكالمات الواردة"><Toggle icon="musical-note-outline" title="نغمة الرنين" value={ringtone} onChange={value => setPrefs({ ringtone: value })} /><Toggle icon="phone-portrait-outline" title="الاهتزاز" value={vibration} onChange={value => setPrefs({ vibration: value })} /></Group>
    <Group><Row icon="settings-outline" title="إشعارات وصل في الهاتف" onPress={() => { void Linking.openSettings(); }} /></Group>
    <T style={styles.hint}>تصلك المكالمات والرسائل والتطبيق مغلق. إذا لم يرنّ هاتفك، افتح إعدادات وصل في الهاتف وفعّل «التشغيل التلقائي» و«العرض على شاشة القفل»، واجعل البطارية «بلا قيود».</T>
  </Shell>;
}

function ChatsPage({ back }: PageProps) {
  const { textSize } = usePrefs();
  return <Shell title="الدردشات" back={back}>
    <T style={styles.section}>حجم خط الرسائل</T>
    <View style={styles.wrap}>{([["small", "صغير"], ["normal", "عادي"], ["large", "كبير"]] as const).map(([key, title]) => <Chip key={key} title={title} active={textSize === key} onPress={() => setPrefs({ textSize: key })} />)}</View>
    <View style={[shared.card, { padding: 14, gap: 8 }]}>{["السلام عليكم، كيفك؟", "وعليكم السلام، بخير الحمد لله"].map((text, index) => <View key={text} style={[styles.sample, index ? { alignSelf: "flex-end", backgroundColor: colors.mine } : null]}><T style={{ fontSize: MESSAGE_SIZE[textSize], lineHeight: MESSAGE_SIZE[textSize] * 1.6 }}>{text}</T></View>)}</View>
  </Shell>;
}

function StoragePage({ notify, back }: PageProps) {
  const [size, setSize] = useState<number | null>(null);
  const load = useCallback(async () => setSize(await temporarySize()), []);
  useEffect(() => { void load(); }, [load]);
  return <Shell title="التخزين" back={back}>
    <Group><Row icon="folder-open-outline" title="ملفات مؤقتة على هاتفك" text="صور وفيديوهات فتحتها أو عدّلتها" value={size === null ? "…" : size ? `\u2066${fileSize(size)}\u2069` : "لا شيء"} /></Group>
    <Button title="تنظيف" outline icon="trash-outline" disabled={!size} onPress={() => { void clearTemporary().then(load).then(() => notify("تم التنظيف.")); }} />
    <T style={styles.hint}>لا يحذف رسائلك ولا مقاطعك، فهي محفوظة على الخادم.</T>
  </Shell>;
}

function HelpPage({ back }: PageProps) {
  return <Shell title="حول وصل" back={back}>
    <Group><Row title="النسخة" value={version} /></Group>
    <Group title="أسئلة شائعة">
      <Row title="كيف أضيف شخصاً؟" text="من الدردشات، اضغط زر المحادثة الجديدة واكتب معرّفه." />
      <Row title="لماذا لا أسمع الرنين؟" text="افتح الإشعارات من الإعدادات واتبع الخطوات المكتوبة هناك." />
      <Row title="كيف أحذف مقطع ريلز؟" text="افتح المقطع من حسابك، ثم اضغط النقاط الثلاث." />
      <Row title="كيف أبلّغ عن شخص؟" text="افتح ملفه الشخصي واضغط إبلاغ في الأسفل." />
    </Group>
  </Shell>;
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 16, paddingBottom: 44 },
  top: { flexDirection: "row", alignItems: "center", minHeight: 58, paddingHorizontal: 10 },
  tip: { flexDirection: "row", alignItems: "center", gap: 14, margin: 16, padding: 14, borderRadius: 18, backgroundColor: "#0b3a38" },
  section: { fontFamily: fonts.bold, fontSize: 15, color: colors.muted, paddingHorizontal: 4 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 58, paddingHorizontal: 16, paddingVertical: 9 },
  hint: { color: colors.muted, fontSize: 12, lineHeight: 20 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  scrim: { flex: 1, justifyContent: "center", padding: 26, backgroundColor: "rgba(0,0,0,0.6)" },
  dialog: { overflow: "hidden", paddingVertical: 4 },
  sample: { alignSelf: "flex-start", maxWidth: "85%", borderRadius: 14, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: colors.theirs },
});
