import React, { ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, BackHandler, Image, KeyboardAvoidingView, PanResponder, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { errorMessage } from "../api";
import { Slider } from "../components/Slider";
import { Button, Chip, Header, IconButton, IconName, T } from "../components/ui";
import { duration } from "../format";
import { fromLeft, leftToRight } from "../physical";
import { deleteLocal, publishReel } from "../reels";
import { Adjust, Clip, clipAt, Edit, EMPTY_EDIT, FILTERS, finalLength, Label, MAX_REEL_MS, MIN_CLIP_MS, MOTIONS, move, NEUTRAL, sourceLength, SPEEDS, split, TEXT_COLORS, toProject, trim } from "../studio";
import { studio, StudioPreview } from "../studioNative";
import { colors, fonts, shared } from "../theme";

type Tool = "cut" | "text" | "filter" | "adjust" | "motion" | "music" | "sound" | "speed";
const TOOLS: { key: Tool; label: string; icon: IconName }[] = [
  { key: "cut", label: "قص", icon: "cut-outline" }, { key: "sound", label: "الصوت", icon: "volume-high-outline" }, { key: "text", label: "نص", icon: "text" }, { key: "filter", label: "فلاتر", icon: "color-filter-outline" },
  { key: "adjust", label: "تصحيح", icon: "options-outline" }, { key: "motion", label: "تأثيرات", icon: "sparkles-outline" }, { key: "music", label: "موسيقى", icon: "musical-notes-outline" }, { key: "speed", label: "السرعة", icon: "speedometer-outline" },
];
const CORRECTIONS: { key: keyof Adjust; label: string }[] = [
  { key: "brightness", label: "الإضاءة" }, { key: "contrast", label: "التباين" }, { key: "saturation", label: "التشبّع" }, { key: "warmth", label: "الحرارة" }, { key: "tint", label: "الصبغة" }, { key: "fade", label: "البهتان" },
];
const percent = (value: number) => `${Math.round(value * 100)}`;
const STRIP = 8;
let serial = 0;
const newId = () => `${Date.now()}-${serial += 1}`;

export function ReelEditor({ token, paused, notify, onClose, onPublished }: { token: string; paused: boolean; notify: (message: string) => void; onClose: () => void; onPublished: () => void }) {
  const [edit, setEdit] = useState<Edit>(EMPTY_EDIT);
  const [past, setPast] = useState<Edit[]>([]);
  const [tool, setTool] = useState<Tool>("cut");
  const [selected, setSelected] = useState(0);
  const [label, setLabel] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [seek, setSeek] = useState<number[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState<number | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  // The state before a finger started to drag, so one drag is one undo step.
  const before = useRef<Edit | null>(null);
  const files = useRef(new Set<string>());
  const alive = useRef(true);
  const total = sourceLength(edit);
  const final = finalLength(edit);
  const clip = edit.clips[Math.min(selected, edit.clips.length - 1)];
  const project = useMemo(() => toProject(edit, false), [edit]);

  useEffect(() => { alive.current = true; return () => { alive.current = false; void studio?.cancelExport().catch(() => undefined); void deleteLocal(...files.current); }; }, []);
  useEffect(() => { if (paused) setPlaying(false); }, [paused]);

  const commit = useCallback((next: Edit) => { const previous = before.current ?? edit; before.current = null; setPast(list => [...list.slice(-39), previous]); setEdit(next); }, [edit]);
  const drag = (next: Edit) => { before.current ??= edit; setEdit(next); };
  const undo = () => { const last = past[past.length - 1]; if (!last) return; setPast(past.slice(0, -1)); setEdit(last); setSelected(index => Math.max(0, Math.min(index, last.clips.length - 1))); if (!last.labels.some(item => item.id === label)) setLabel(null); };
  const go = useCallback((ms: number) => { setPosition(ms); setSeek([ms, Date.now()]); }, []);

  const leave = useCallback(() => {
    if (exporting !== null) return;
    if (!edit.clips.length) return onClose();
    setPlaying(false);
    Alert.alert("ترك التعديل؟", "ستفقد تعديلاتك على هذا الفيديو.", [{ text: "متابعة التعديل", style: "cancel" }, { text: "ترك", style: "destructive", onPress: onClose }]);
  }, [edit.clips.length, exporting, onClose]);
  useEffect(() => {
    if (result) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => { leave(); return true; });
    return () => subscription.remove();
  }, [leave, result]);

  async function add(source: "gallery" | "camera") {
    if (!studio || loading) return;
    setPlaying(false);
    try {
      if (source === "camera" && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return notify("اسمح لوصل باستخدام الكاميرا من إعدادات الهاتف.");
      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["videos"], videoMaxDuration: 60, quality: 1 };
      const picked = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync({ ...options, allowsMultipleSelection: true, selectionLimit: 10, orderedSelection: true });
      if (picked.canceled) return;
      setLoading(true);
      let room = MAX_REEL_MS * edit.speed - total;
      const clips: Clip[] = [];
      for (const asset of picked.assets) {
        files.current.add(asset.uri);
        const info = await studio.probe(asset.uri).catch(() => null);
        if (!info?.hasVideo || info.durationMs < MIN_CLIP_MS) { notify("تعذّر فتح أحد المقاطع."); continue; }
        if (room < MIN_CLIP_MS) { notify("وصل الفيديو إلى دقيقة. قصّر مقطعاً لإضافة غيره."); break; }
        const sourceMs = Math.floor(info.durationMs);
        const endMs = Math.min(sourceMs, Math.floor(room));
        room -= endMs;
        clips.push({ id: newId(), uri: asset.uri, sourceMs, startMs: 0, endMs });
      }
      if (!alive.current || !clips.length) return;
      commit({ ...edit, clips: [...edit.clips, ...clips] });
      setSelected(edit.clips.length); setTool("cut");
      for (const item of clips) {
        const strip = await studio.frames(item.uri, Array.from({ length: STRIP }, (_, i) => (item.sourceMs * (i + 0.5)) / STRIP), 160, false).catch(() => [] as string[]);
        strip.forEach(uri => files.current.add(uri));
        // Undo steps keep the pictures too, so they are matched by file.
        const paint = (value: Edit) => ({ ...value, clips: value.clips.map(entry => entry.uri === item.uri ? { ...entry, strip, thumb: strip[0] } : entry) });
        if (alive.current) { setEdit(paint); setPast(list => list.map(paint)); }
      }
    } catch (e) { notify(errorMessage(e, "تعذّر فتح الفيديو")); }
    finally { if (alive.current) setLoading(false); }
  }

  async function addMusic() {
    if (!studio) return;
    setPlaying(false);
    try {
      const picked = await DocumentPicker.getDocumentAsync({ type: "audio/*", copyToCacheDirectory: true });
      const file = picked.canceled ? null : picked.assets[0];
      if (!file) return;
      files.current.add(file.uri);
      const info = await studio.probe(file.uri).catch(() => null);
      if (!info?.durationMs) return notify("تعذّر فتح ملف الصوت.");
      commit({ ...edit, music: { uri: file.uri, name: file.name.replace(/\.[^.]+$/, ""), durationMs: info.durationMs, startMs: 0, volume: 0.8 }, volume: edit.volume === 1 ? 0.5 : edit.volume });
    } catch (e) { notify(errorMessage(e, "تعذّر فتح ملف الصوت")); }
  }

  function addText() {
    const item: Label = { id: newId(), text: "", x: 0.5, y: 0.3 + (edit.labels.length % 5) * 0.1, size: 0.09, color: "#ffffff", box: 0 };
    commit({ ...edit, labels: [...edit.labels, item] }); setLabel(item.id); setTool("text");
  }
  const changeLabel = (id: string, change: Partial<Label>, live = false) => (live ? drag : commit)({ ...edit, labels: edit.labels.map(item => item.id === id ? { ...item, ...change } : item) });

  async function next() {
    if (!studio || !edit.clips.length) return;
    setPlaying(false); setExporting(0);
    const listener = studio.addListener("onExportProgress", event => { if (alive.current) setExporting(event.progress); });
    try {
      // Lets the preview release the phone's video hardware first.
      await new Promise(resolve => setTimeout(resolve, 350));
      const file = await studio.export(toProject(edit, true));
      if (alive.current) setResult(file); else void deleteLocal(file);
    } catch (e: any) { if (alive.current && e?.code !== "CANCELLED") notify("تعذّر تجهيز الفيديو. جرّب مقطعاً آخر أو أقصر."); }
    finally { listener.remove(); if (alive.current) setExporting(null); }
  }

  if (!studio || !StudioPreview) return <View style={styles.page}><Header title="إنشاء ريلز" onBack={onClose} /><View style={styles.center}><T>محرّر الفيديو يعمل في تطبيق أندرويد.</T></View></View>;
  if (result) return <Publish video={result} token={token} notify={notify} onBack={() => { void deleteLocal(result); setResult(null); }} onPublished={() => { void deleteLocal(result); onPublished(); }} />;

  const tooLong = final > MAX_REEL_MS + 50;
  const muted = edit.volume === 0;
  const toggleSound = () => commit({ ...edit, volume: muted ? 1 : 0 });
  const active = edit.labels.find(item => item.id === label);
  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Header title="إنشاء ريلز" onBack={leave}><IconButton name="arrow-undo" label="تراجع" disabled={!past.length} onPress={undo} /></Header>
      {!edit.clips.length ? (
        <View style={[styles.center, { paddingHorizontal: 30 }]}>
          <Ionicons name="film-outline" size={72} color={colors.accent} />
          <T style={{ textAlign: "center", color: colors.muted }}>اختر مقطعاً أو أكثر، أو صوّر الآن. طول الريلز حتى دقيقة.</T>
          {loading ? <ActivityIndicator color={colors.accent} /> : <View style={{ alignSelf: "stretch", gap: 12 }}><Button title="اختيار من الهاتف" icon="images-outline" onPress={() => { void add("gallery"); }} /><Button title="تصوير فيديو" outline icon="videocam-outline" onPress={() => { void add("camera"); }} /></View>}
        </View>
      ) : <>
        <View style={styles.stage} onLayout={event => { const { width, height } = event.nativeEvent.layout; const fit = Math.min(width, (height * 9) / 16); setFrame({ width: fit, height: (fit * 16) / 9 }); }}>
          {frame.width > 0 && <View style={[styles.frame, frame]}>
            {exporting === null && <StudioPreview project={project} playing={playing && !paused} seek={seek} style={StyleSheet.absoluteFill}
              onTick={event => { if (playing) setPosition(event.nativeEvent.positionMs); }} onProblem={() => { setPlaying(false); notify("تعذّرت معاينة هذا المقطع على هاتفك."); }} />}
            <Pressable accessibilityRole="button" accessibilityLabel={playing ? "إيقاف مؤقت" : "تشغيل"} onPress={() => { if (label && tool === "text" && !playing) setLabel(null); else setPlaying(!playing); }} style={[StyleSheet.absoluteFill, styles.center]}>
              {!playing && <View style={styles.play}><Ionicons name="play" size={30} color={colors.text} /></View>}
            </Pressable>
            {edit.labels.map(item => <TextLayer key={item.id} item={item} frame={frame} selected={item.id === label && !playing} onSelect={() => { setLabel(item.id); setTool("text"); setPlaying(false); }} onMove={(x, y, done) => changeLabel(item.id, { x, y }, !done)} />)}
            <View style={styles.mute}><IconButton name={muted ? "volume-mute" : "volume-high"} label={muted ? "تشغيل صوت الفيديو" : "كتم صوت الفيديو"} size={22} color={muted ? colors.danger : colors.text} onPress={toggleSound} /></View>
          </View>}
        </View>
        <View style={{ paddingHorizontal: 14 }}>
          <Slider value={Math.min(position, total)} min={0} max={total} onChange={value => { setPlaying(false); go(value); }} />
          <T style={[styles.time, tooLong && { color: colors.danger }]}>{`\u2066${duration(position / edit.speed)} / ${duration(final)}\u2069`}{tooLong ? " · الحد دقيقة واحدة" : ""}</T>
        </View>
        <View><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.clips}>
          {edit.clips.map((item, index) => (
            <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`المقطع ${index + 1}`} accessibilityState={{ selected: index === selected }} onPress={() => { setSelected(index); setTool("cut"); setPlaying(false); go(edit.clips.slice(0, index).reduce((sum, entry) => sum + entry.endMs - entry.startMs, 0)); }} style={[styles.clip, { width: Math.max(52, Math.min(130, (item.endMs - item.startMs) / 90)) }, index === selected && { borderColor: colors.accent }]}>
              {!!item.thumb && <Image source={{ uri: item.thumb }} style={StyleSheet.absoluteFill} />}
              <T style={styles.clipTime}>{duration(item.endMs - item.startMs)}</T>
            </Pressable>
          ))}
          <Pressable accessibilityRole="button" accessibilityLabel="إضافة مقطع" disabled={loading} onPress={() => { void add("gallery"); }} style={[styles.clip, { width: 52, alignItems: "center", justifyContent: "center" }]}>{loading ? <ActivityIndicator color={colors.accent} /> : <Ionicons name="add" size={26} color={colors.text} />}</Pressable>
        </ScrollView></View>
        <View style={styles.panel}>
          {tool === "cut" && clip && <Panel>
            <Trimmer key={clip.id} clip={clip} playhead={clipAt(edit, position)?.index === selected ? clipAt(edit, position)!.sourceMs : null}
              onChange={(value, side) => { setPlaying(false); drag({ ...edit, clips: edit.clips.map(item => item.id === clip.id ? value : item) }); const start = edit.clips.slice(0, selected).reduce((sum, entry) => sum + entry.endMs - entry.startMs, 0); go(side === "start" ? start : Math.max(start, start + value.endMs - value.startMs - 40)); }}
              onDone={() => commit(edit)} />
            <View style={styles.tools}>
              <Mini icon="git-commit-outline" label="تقسيم هنا" onPress={() => { const next = split(edit, position, newId()); if (next) { commit(next); setSelected((clipAt(edit, position)?.index ?? 0) + 1); } else notify("حرّك المؤشر داخل المقطع للتقسيم."); }} />
              <Mini icon="arrow-back" label="لليسار" disabled={selected === 0} onPress={() => { commit({ ...edit, clips: move(edit.clips, selected, -1) }); setSelected(selected - 1); }} />
              <Mini icon="arrow-forward" label="لليمين" disabled={selected >= edit.clips.length - 1} onPress={() => { commit({ ...edit, clips: move(edit.clips, selected, 1) }); setSelected(selected + 1); }} />
              <Mini icon="copy-outline" label="تكرار" onPress={() => commit({ ...edit, clips: [...edit.clips.slice(0, selected + 1), { ...clip, id: newId() }, ...edit.clips.slice(selected + 1)] })} />
              <Mini icon="trash-outline" label="حذف" danger onPress={() => { setPlaying(false); commit({ ...edit, clips: edit.clips.filter(item => item.id !== clip.id) }); setSelected(Math.max(0, selected - 1)); go(0); }} />
            </View>
          </Panel>}
          {tool === "text" && <Panel>
            {active ? <>
              <View style={[shared.row, { gap: 8 }]}>
                <TextInput accessibilityLabel="النص على الفيديو" autoFocus={!active.text} value={active.text} onChangeText={text => changeLabel(active.id, { text }, true)} onEndEditing={() => { if (before.current) commit(edit); }} maxLength={120} multiline placeholder="اكتب النص…" placeholderTextColor={colors.muted} style={[shared.input, { flex: 1, minHeight: 44, maxHeight: 60 }]} />
                <IconButton name="trash-outline" label="حذف النص" color={colors.danger} onPress={() => { commit({ ...edit, labels: edit.labels.filter(item => item.id !== active.id) }); setLabel(null); }} />
                <IconButton name="checkmark" label="تم" color={colors.accent} onPress={() => setLabel(null)} />
              </View>
              <Slider label="الحجم" value={active.size} min={0.04} max={0.22} onChange={size => changeLabel(active.id, { size }, true)} onDone={size => changeLabel(active.id, { size })} />
              <View style={[shared.row, { gap: 9 }]}>
                {TEXT_COLORS.map(color => <Pressable key={color} accessibilityRole="button" accessibilityLabel={`لون ${color}`} accessibilityState={{ selected: active.color === color }} onPress={() => changeLabel(active.id, { color })} style={[styles.swatch, { backgroundColor: color }, active.color === color && { borderColor: colors.accent }]} />)}
                <View style={{ flex: 1 }} />
                <Mini icon="square" label={["بلا خلفية", "خلفية سوداء", "خلفية بيضاء"][active.box]} onPress={() => changeLabel(active.id, { box: ((active.box + 1) % 3) as Label["box"] })} />
              </View>
            </> : <><Button title="إضافة نص" outline icon="text" disabled={edit.labels.length >= 10} onPress={addText} />{!!edit.labels.length && <T style={styles.hint}>اضغط على النص لتعديله، واسحبه لتغيير مكانه.</T>}</>}
          </Panel>}
          {tool === "filter" && <Choices items={FILTERS} value={edit.filter} onPick={filter => commit({ ...edit, filter })} />}
          {tool === "motion" && <Panel><Choices items={MOTIONS} value={edit.motion} onPick={motion => { commit({ ...edit, motion }); setPlaying(true); }} />
            <View style={styles.tools}><Mini icon="swap-horizontal" label="مرآة" on={edit.mirror} onPress={() => commit({ ...edit, mirror: !edit.mirror })} /><Mini icon="expand" label="ملء الشاشة" on={edit.fill} onPress={() => commit({ ...edit, fill: !edit.fill })} /></View>
          </Panel>}
          {tool === "adjust" && <ScrollView contentContainerStyle={{ paddingHorizontal: 16 }}>
            {CORRECTIONS.map(({ key, label: title }) => <Slider key={key} label={title} value={edit.adjust[key]} min={key === "fade" ? 0 : -1} max={1} format={percent} onChange={value => drag({ ...edit, adjust: { ...edit.adjust, [key]: value } })} onDone={value => commit({ ...edit, adjust: { ...edit.adjust, [key]: value } })} />)}
            <Pressable accessibilityRole="button" onPress={() => commit({ ...edit, adjust: NEUTRAL })}><T style={{ color: colors.accent, textAlign: "center", padding: 8 }}>إعادة ضبط</T></Pressable>
          </ScrollView>}
          {tool === "music" && <Panel>
            {edit.music ? <>
              <View style={[shared.row, { gap: 8 }]}><Ionicons name="musical-notes" size={20} color={colors.accent} /><T numberOfLines={1} style={{ flex: 1, fontFamily: fonts.medium }}>{edit.music.name}</T><IconButton name="trash-outline" label="حذف الموسيقى" color={colors.danger} onPress={() => commit({ ...edit, music: null, volume: 1 })} /></View>
              {edit.music.durationMs > 3000 && <Slider label="البداية من" value={edit.music.startMs} min={0} max={edit.music.durationMs - 1000} format={duration} onChange={startMs => drag({ ...edit, music: { ...edit.music!, startMs: Math.round(startMs) } })} onDone={startMs => commit({ ...edit, music: { ...edit.music!, startMs: Math.round(startMs) } })} />}
              <Slider label="الموسيقى" value={edit.music.volume} min={0} max={1} format={percent} onChange={volume => drag({ ...edit, music: { ...edit.music!, volume } })} onDone={volume => commit({ ...edit, music: { ...edit.music!, volume } })} />
              <Slider label="صوت الفيديو" value={edit.volume} min={0} max={1} format={percent} onChange={volume => drag({ ...edit, volume })} onDone={volume => commit({ ...edit, volume })} />
            </> : <><Button title="اختيار ملف صوت من الهاتف" outline icon="musical-notes-outline" onPress={() => { void addMusic(); }} /><T style={styles.hint}>استخدم صوتاً يحق لك نشره.</T></>}
          </Panel>}
          {tool === "sound" && <Panel>
            <Slider label="صوت الفيديو" value={edit.volume} min={0} max={1} format={percent} onChange={volume => drag({ ...edit, volume })} onDone={volume => commit({ ...edit, volume })} />
            {edit.music && <Slider label="الموسيقى" value={edit.music.volume} min={0} max={1} format={percent} onChange={volume => drag({ ...edit, music: { ...edit.music!, volume } })} onDone={volume => commit({ ...edit, music: { ...edit.music!, volume } })} />}
            <Button title={muted ? "تشغيل صوت الفيديو" : "كتم صوت الفيديو"} outline icon={muted ? "volume-high-outline" : "volume-mute-outline"} onPress={toggleSound} />
          </Panel>}
          {tool === "speed" && <Panel>
            <Choices items={SPEEDS.map(speed => ({ key: String(speed), title: `${speed}×` }))} value={String(edit.speed)} onPick={speed => commit({ ...edit, speed: Number(speed) })} />
          </Panel>}
        </View>
        <View style={styles.toolbarBox}><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.toolbar}>
          {TOOLS.map(item => <Pressable key={item.key} accessibilityRole="tab" accessibilityState={{ selected: tool === item.key }} onPress={() => { setTool(item.key); if (item.key !== "text") setLabel(null); }} style={styles.toolButton}><Ionicons name={item.icon} size={24} color={tool === item.key ? colors.accent : colors.text} /><T style={{ fontSize: 11, color: tool === item.key ? colors.accent : colors.text }}>{item.label}</T></Pressable>)}
        </ScrollView></View>
        <View style={{ paddingHorizontal: 16, paddingBottom: 12 }}><Button title="التالي" disabled={tooLong || loading} onPress={() => { void next(); }} /></View>
      </>}
      {exporting !== null && <View style={styles.overlay}>
        <ActivityIndicator size="large" color={colors.accent} />
        <T style={{ fontFamily: fonts.bold, fontSize: 20 }}>{`جارٍ تجهيز الفيديو ${exporting}%`}</T>
        <T style={{ color: colors.muted }}>أبقِ التطبيق مفتوحاً.</T>
        <Button title="إلغاء" outline onPress={() => { void studio?.cancelExport(); }} />
      </View>}
    </KeyboardAvoidingView>
  );
}

const Panel = ({ children }: { children: ReactNode }) => <View style={{ paddingHorizontal: 16, gap: 8, justifyContent: "center", flex: 1 }}>{children}</View>;

function Choices({ items, value, onPick }: { items: { key: string; title: string }[]; value: string; onPick: (key: string) => void }) {
  return <View style={{ justifyContent: "center", flexGrow: 1 }}><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 14, alignItems: "center" }}>{items.map(item => <Chip key={item.key} title={item.title} active={value === item.key} onPress={() => onPick(item.key)} />)}</ScrollView></View>;
}

function Mini({ icon, label, onPress, disabled, danger, on }: { icon: IconName; label: string; onPress: () => void; disabled?: boolean; danger?: boolean; on?: boolean }) {
  const color = danger ? colors.danger : on ? colors.accent : colors.text;
  return <Pressable accessibilityRole="button" accessibilityState={{ selected: on, disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [{ alignItems: "center", gap: 2, minWidth: 54, opacity: disabled ? 0.35 : pressed ? 0.6 : 1 }]}><Ionicons name={icon} size={21} color={color} /><T style={{ fontSize: 11, color }}>{label}</T></Pressable>;
}

/** Text over the preview. Its size and place are fractions of the frame, exactly as in the finished video. */
function TextLayer({ item, frame, selected, onSelect, onMove }: { item: Label; frame: { width: number; height: number }; selected: boolean; onSelect: () => void; onMove: (x: number, y: number, done: boolean) => void }) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const latest = useRef({ item, frame, onSelect, onMove, x: 0, y: 0, moved: false });
  Object.assign(latest.current, { item, frame, onSelect, onMove });
  const responder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { const now = latest.current; now.x = now.item.x; now.y = now.item.y; now.moved = false; now.onSelect(); },
    onPanResponderMove: (_, gesture) => { const now = latest.current; if (!now.moved && Math.abs(gesture.dx) + Math.abs(gesture.dy) < 4) return; now.moved = true; now.onMove(...place(gesture), false); },
    onPanResponderRelease: (_, gesture) => { if (latest.current.moved) latest.current.onMove(...place(gesture), true); },
    onPanResponderTerminate: (_, gesture) => { if (latest.current.moved) latest.current.onMove(...place(gesture), true); },
  })).current;
  function place(gesture: { dx: number; dy: number }): [number, number] {
    const { x, y, frame: area } = latest.current;
    const near = (value: number) => (Math.abs(value - 0.5) < 0.015 ? 0.5 : Math.max(0.05, Math.min(0.95, value)));
    return [near(x + gesture.dx / area.width), near(y + gesture.dy / area.height)];
  }
  const size = item.size * frame.width;
  const pad = item.box ? size * 0.35 : 0;
  return (
    <View {...responder.panHandlers} accessibilityRole="button" accessibilityLabel={`نص: ${item.text || "فارغ"}`} onLayout={event => setBox(event.nativeEvent.layout)}
      style={[styles.layer, { maxWidth: frame.width * 0.9 + pad * 2, ...fromLeft(item.x * frame.width - box.width / 2), top: item.y * frame.height - box.height / 2, opacity: box.width ? 1 : 0, paddingHorizontal: pad, paddingVertical: pad / 2, borderRadius: pad, backgroundColor: ["transparent", "rgba(0,0,0,0.65)", "#ffffff"][item.box] }, selected && styles.layerOn]}>
      <T style={{ fontFamily: fonts.bold, textAlign: "center", fontSize: size, lineHeight: size * 1.87, color: item.text ? item.color : colors.muted, ...(item.box ? {} : { textShadowColor: "rgba(0,0,0,0.7)", textShadowRadius: size * 0.12, textShadowOffset: { width: 0, height: size * 0.04 } }) }}>{item.text || "نص"}</T>
    </View>
  );
}

const HANDLE = 20;
/** Two handles over pictures of the whole original clip. */
function Trimmer({ clip, playhead, onChange, onDone }: { clip: Clip; playhead: number | null; onChange: (clip: Clip, side: "start" | "end") => void; onDone: () => void }) {
  const [width, setWidth] = useState(0);
  const latest = useRef({ clip, width, onChange, onDone, from: 0 });
  Object.assign(latest.current, { clip, width, onChange, onDone });
  const make = (side: "start" | "end") => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: () => { latest.current.from = side === "start" ? latest.current.clip.startMs : latest.current.clip.endMs; },
    onPanResponderMove: (_, gesture) => { const now = latest.current; now.onChange(trim(now.clip, side, now.from + (gesture.dx / Math.max(1, now.width - HANDLE * 2)) * now.clip.sourceMs), side); },
    onPanResponderRelease: () => latest.current.onDone(),
    onPanResponderTerminate: () => latest.current.onDone(),
  });
  const start = useRef(make("start")).current;
  const end = useRef(make("end")).current;
  const at = (ms: number) => (ms / clip.sourceMs) * Math.max(0, width - HANDLE * 2);
  return (
    <View style={{ height: 56 }} onLayout={event => setWidth(event.nativeEvent.layout.width)}>
      <View style={styles.strip}>{clip.strip?.map(uri => <Image key={uri} source={{ uri }} style={{ flex: 1, height: 56 }} />)}</View>
      {width > 0 && <>
        <View pointerEvents="none" style={[styles.cut, fromLeft(HANDLE), { width: at(clip.startMs) }]} />
        <View pointerEvents="none" style={[styles.cut, fromLeft(HANDLE + at(clip.endMs)), { width: Math.max(0, width - HANDLE * 2 - at(clip.endMs)) }]} />
        <View pointerEvents="none" style={[styles.kept, fromLeft(at(clip.startMs) + HANDLE), { width: at(clip.endMs) - at(clip.startMs) }]} />
        {playhead !== null && <View pointerEvents="none" style={[styles.playhead, fromLeft(HANDLE + at(playhead))]} />}
        <View {...start.panHandlers} accessibilityRole="adjustable" accessibilityLabel="بداية المقطع" hitSlop={10} style={[styles.handle, fromLeft(at(clip.startMs))]}><Ionicons name="chevron-back" size={17} color={colors.onAccent} /></View>
        <View {...end.panHandlers} accessibilityRole="adjustable" accessibilityLabel="نهاية المقطع" hitSlop={10} style={[styles.handle, fromLeft(HANDLE + at(clip.endMs))]}><Ionicons name="chevron-forward" size={17} color={colors.onAccent} /></View>
      </>}
    </View>
  );
}

function Publish({ video, token, notify, onBack, onPublished }: { video: string; token: string; notify: (message: string) => void; onBack: () => void; onPublished: () => void }) {
  const [caption, setCaption] = useState("");
  const [info, setInfo] = useState<{ durationMs: number; width: number; height: number } | null>(null);
  const [options, setOptions] = useState<string[]>([]);
  const [cover, setCover] = useState(0);
  const [sent, setSent] = useState<number | null>(null);
  const [error, setError] = useState("");
  const stop = useRef(false);
  const made = useRef<string[]>([]);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const details = await studio!.probe(video);
        const pictures = await studio!.frames(video, Array.from({ length: 6 }, (_, i) => (details.durationMs * (i + 0.2)) / 6), 720, true);
        made.current = pictures;
        if (alive) { setInfo(details); setOptions(pictures); if (!pictures.length) setError("تعذّر تجهيز صورة الغلاف."); }
      } catch { if (alive) setError("تعذّر فتح الفيديو الجاهز."); }
    })();
    return () => { alive = false; stop.current = true; void deleteLocal(...made.current); };
  }, [video]);
  useEffect(() => { const subscription = BackHandler.addEventListener("hardwareBackPress", () => { if (sent === null) onBack(); return true; }); return () => subscription.remove(); }, [onBack, sent]);
  async function publish() {
    if (!info || !options[cover]) return;
    stop.current = false; setSent(0); setError("");
    try {
      await publishReel(token, { video, cover: options[cover], caption: caption.trim(), width: info.width, height: info.height }, setSent, () => stop.current);
      notify("تم نشر الريلز 🎉");
      onPublished();
    } catch (e) { setError(errorMessage(e, "تعذّر نشر الريلز")); setSent(null); }
  }
  return (
    <KeyboardAvoidingView style={styles.page} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Header title="نشر الريلز" onBack={() => { if (sent === null) onBack(); }} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 14 }}>
        <View style={{ alignItems: "center" }}>{options[cover] ? <Image source={{ uri: options[cover] }} style={styles.cover} /> : <View style={[styles.cover, styles.center]}><ActivityIndicator color={colors.accent} /></View>}</View>
        <T style={{ fontFamily: fonts.bold }}>صورة الغلاف</T>
        <View style={{ flexDirection: "row", gap: 6 }}>{options.map((uri, index) => <Pressable key={uri} accessibilityRole="button" accessibilityLabel={`غلاف ${index + 1}`} accessibilityState={{ selected: cover === index }} onPress={() => setCover(index)} style={[styles.option, cover === index && { borderColor: colors.accent }]}><Image source={{ uri }} style={{ flex: 1, borderRadius: 7 }} /></Pressable>)}</View>
        <TextInput accessibilityLabel="وصف الريلز" value={caption} onChangeText={setCaption} editable={sent === null} multiline maxLength={500} placeholder="اكتب وصفاً… وأضف #وسوم" placeholderTextColor={colors.muted} style={[shared.input, { minHeight: 96, textAlignVertical: "top" }]} />
        <T style={styles.hint}>يظهر لكل مستخدمي وصل، وتقدر تحذفه في أي وقت.</T>
        {!!error && <T style={{ color: colors.danger }}>{error}</T>}
        {sent === null ? <Button title="نشر" icon="cloud-upload-outline" disabled={!options.length} onPress={() => { void publish(); }} /> : <View style={{ gap: 10 }}>
          <View style={styles.bar}><View style={{ width: `${Math.round(sent * 100)}%`, height: 6, backgroundColor: colors.accent }} /></View>
          <T style={{ textAlign: "center" }}>{sent < 1 ? `جارٍ الرفع ${Math.round(sent * 100)}%` : "لحظة واحدة…"}</T>
          {sent < 1 && <Button title="إلغاء" outline onPress={() => { stop.current = true; }} />}
        </View>}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  page: { ...StyleSheet.absoluteFillObject, backgroundColor: colors.background, zIndex: 20, elevation: 20 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 18 },
  stage: { flex: 1, alignItems: "center", justifyContent: "center", marginHorizontal: 14 },
  frame: { borderRadius: 14, overflow: "hidden", backgroundColor: "#000" },
  play: { width: 60, height: 60, borderRadius: 30, paddingLeft: 4, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0,0,0,0.5)" },
  mute: { position: "absolute", top: 8, end: 8, borderRadius: 22, backgroundColor: "rgba(0,0,0,0.5)" },
  layer: { position: "absolute", borderWidth: 1, borderColor: "transparent" },
  layerOn: { borderColor: colors.accent, borderStyle: "dashed" },
  time: { fontSize: 12, textAlign: "center", color: colors.muted, marginTop: -6, marginBottom: 6 },
  clips: { flexDirection: leftToRight, gap: 6, paddingHorizontal: 14 },
  clip: { height: 54, borderRadius: 10, overflow: "hidden", backgroundColor: colors.raised, borderWidth: 2, borderColor: colors.line },
  clipTime: { position: "absolute", bottom: 0, left: 4, fontSize: 10, lineHeight: 16, textShadowColor: "#000", textShadowRadius: 4 },
  panel: { height: 184, paddingVertical: 6 },
  tools: { flexDirection: "row", justifyContent: "space-evenly" },
  toolbarBox: { borderTopWidth: 1, borderTopColor: colors.line },
  toolbar: { flexGrow: 1, justifyContent: "space-between", paddingHorizontal: 8, paddingVertical: 8 },
  toolButton: { minWidth: 47, alignItems: "center", gap: 2 },
  hint: { fontSize: 12, color: colors.muted, textAlign: "center" },
  swatch: { width: 27, height: 27, borderRadius: 14, borderWidth: 3, borderColor: colors.line },
  strip: { position: "absolute", left: HANDLE, right: HANDLE, height: 56, flexDirection: leftToRight, overflow: "hidden", backgroundColor: colors.raised },
  cut: { position: "absolute", height: 56, backgroundColor: "rgba(3,7,9,0.75)" },
  kept: { position: "absolute", height: 56, borderTopWidth: 3, borderBottomWidth: 3, borderColor: colors.accent },
  playhead: { position: "absolute", height: 56, width: 2, backgroundColor: colors.text },
  handle: { position: "absolute", width: HANDLE, height: 56, borderRadius: 6, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  overlay: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", gap: 16, backgroundColor: "rgba(3,7,9,0.93)", zIndex: 5, elevation: 5 },
  cover: { width: 168, height: 299, borderRadius: 16, backgroundColor: colors.raised },
  option: { flex: 1, aspectRatio: 0.56, borderRadius: 10, borderWidth: 2, borderColor: "transparent", overflow: "hidden" },
  bar: { height: 6, borderRadius: 3, overflow: "hidden", backgroundColor: colors.line },
});
