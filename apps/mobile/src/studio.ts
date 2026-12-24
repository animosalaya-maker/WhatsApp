/** The editing rules, without any interface. The native editor receives the result of toProject(). */
export const MAX_REEL_MS = 60_000;
export const MIN_CLIP_MS = 500;

export type Clip = { id: string; uri: string; sourceMs: number; startMs: number; endMs: number; thumb?: string; strip?: string[] };
export type Adjust = { brightness: number; contrast: number; saturation: number; warmth: number; tint: number; fade: number };
export type Label = { id: string; text: string; x: number; y: number; size: number; color: string; box: 0 | 1 | 2 };
export type Music = { uri: string; name: string; durationMs: number; startMs: number; volume: number };
export type Edit = {
  clips: Clip[]; speed: number; volume: number; music: Music | null; fill: boolean; mirror: boolean; motion: string; filter: string; adjust: Adjust; labels: Label[];
};

export const NEUTRAL: Adjust = { brightness: 0, contrast: 0, saturation: 0, warmth: 0, tint: 0, fade: 0 };
export const EMPTY_EDIT: Edit = { clips: [], speed: 1, volume: 1, music: null, fill: true, mirror: false, motion: "none", filter: "none", adjust: NEUTRAL, labels: [] };

export const FILTERS: { key: string; title: string; look: Partial<Adjust> }[] = [
  { key: "none", title: "بدون", look: {} },
  { key: "vivid", title: "حيوي", look: { saturation: 0.35, contrast: 0.15 } },
  { key: "warm", title: "دافئ", look: { warmth: 0.6, saturation: 0.1 } },
  { key: "cool", title: "بارد", look: { warmth: -0.6 } },
  { key: "cinema", title: "سينما", look: { contrast: 0.3, saturation: -0.2, warmth: 0.25, fade: 0.2 } },
  { key: "mono", title: "أبيض وأسود", look: { saturation: -1, contrast: 0.15 } },
  { key: "old", title: "قديم", look: { saturation: -0.55, warmth: 0.75, fade: 0.45 } },
  { key: "soft", title: "ناعم", look: { contrast: -0.25, brightness: 0.12, fade: 0.2 } },
  { key: "drama", title: "درامي", look: { contrast: 0.6, saturation: -0.35, brightness: -0.08 } },
  { key: "rose", title: "وردي", look: { tint: 0.5, brightness: 0.05, fade: 0.15 } },
];
export const MOTIONS = [
  { key: "none", title: "بدون" }, { key: "zoom", title: "تقريب" }, { key: "pulse", title: "نبض" }, { key: "swing", title: "تأرجح" }, { key: "shake", title: "اهتزاز" },
];
export const SPEEDS = [0.5, 0.75, 1, 1.5, 2, 3];
export const TEXT_COLORS = ["#ffffff", "#030709", "#14e8d9", "#ffd23f", "#ff5d73", "#7cff6b", "#b48cff"];

type Matrix = number[];
const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** Column-major, like OpenGL: the result applies b first. */
const multiply = (a: Matrix, b: Matrix): Matrix => Array.from({ length: 16 }, (_, i) => {
  const row = i % 4, column = Math.floor(i / 4);
  return a[row] * b[column * 4] + a[row + 4] * b[column * 4 + 1] + a[row + 8] * b[column * 4 + 2] + a[row + 12] * b[column * 4 + 3];
});
/** Scales each colour, then adds an offset. */
const channels = (scale: [number, number, number], offset = 0): Matrix => [scale[0], 0, 0, 0, 0, scale[1], 0, 0, 0, 0, scale[2], 0, offset, offset, offset, 1];

export function colourMatrix(adjust: Adjust): Matrix {
  const { brightness, contrast, saturation, warmth, tint, fade } = adjust;
  const level = 1 + contrast * (contrast > 0 ? 0.8 : 0.5);
  const colour = 1 + saturation;
  const [r, g, b] = [0.2126, 0.7152, 0.0722].map(part => part * (1 - colour));
  const steps: Matrix[] = [
    [r + colour, r, r, 0, g, g + colour, g, 0, b, b, b + colour, 0, 0, 0, 0, 1],
    channels([1 + warmth * 0.18, 1 + warmth * 0.03, 1 - warmth * 0.2]),
    channels([1 + tint * 0.06, 1 - tint * 0.12, 1 + tint * 0.06]),
    channels([level, level, level], 0.5 * (1 - level)),
    channels([1, 1, 1], brightness * 0.3),
    channels([1 - fade * 0.3, 1 - fade * 0.3, 1 - fade * 0.3], fade * 0.14),
  ];
  return steps.reduce((all, step) => multiply(step, all), IDENTITY);
}

export function combined(edit: Pick<Edit, "filter" | "adjust">): Adjust {
  const look = FILTERS.find(item => item.key === edit.filter)?.look ?? {};
  return Object.fromEntries((Object.keys(NEUTRAL) as (keyof Adjust)[]).map(key => [key, Math.max(-1, Math.min(1, (look[key] ?? 0) + edit.adjust[key]))])) as Adjust;
}
export const isNeutral = (adjust: Adjust) => Object.values(adjust).every(value => value === 0);

/** Before the speed is applied. */
export const sourceLength = (edit: Pick<Edit, "clips">) => edit.clips.reduce((sum, clip) => sum + clip.endMs - clip.startMs, 0);
export const finalLength = (edit: Pick<Edit, "clips" | "speed">) => sourceLength(edit) / edit.speed;

/** Which clip plays at a moment, and the moment inside its original file. */
export function clipAt(edit: Pick<Edit, "clips">, positionMs: number) {
  let start = 0;
  for (const [index, clip] of edit.clips.entries()) {
    const length = clip.endMs - clip.startMs;
    if (positionMs < start + length || index === edit.clips.length - 1) return { index, startsAt: start, sourceMs: Math.min(clip.endMs, clip.startMs + Math.max(0, positionMs - start)) };
    start += length;
  }
  return null;
}

export function split(edit: Edit, positionMs: number, newId: string): Edit | null {
  const at = clipAt(edit, positionMs);
  if (!at) return null;
  const clip = edit.clips[at.index];
  const cut = Math.round(at.sourceMs);
  if (cut - clip.startMs < MIN_CLIP_MS || clip.endMs - cut < MIN_CLIP_MS) return null;
  return { ...edit, clips: [...edit.clips.slice(0, at.index), { ...clip, endMs: cut }, { ...clip, id: newId, startMs: cut }, ...edit.clips.slice(at.index + 1)] };
}

export function trim(clip: Clip, side: "start" | "end", valueMs: number): Clip {
  const value = Math.round(valueMs);
  return side === "start" ? { ...clip, startMs: Math.max(0, Math.min(value, clip.endMs - MIN_CLIP_MS)) } : { ...clip, endMs: Math.min(clip.sourceMs, Math.max(value, clip.startMs + MIN_CLIP_MS)) };
}

export function move<Item>(items: Item[], index: number, step: number): Item[] {
  const target = index + step;
  if (target < 0 || target >= items.length) return items;
  const next = [...items];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

const LABEL_FONT = "Cairo_700Bold";
/** ARGB as a signed 32-bit number, as Android stores colours. */
export const androidColour = (hex: string) => (0xff000000 | parseInt(hex.slice(1), 16)) | 0;

export function toProject(edit: Edit, forExport: boolean): string {
  const adjust = combined(edit);
  return JSON.stringify({
    clips: edit.clips.map(({ uri, startMs, endMs }) => ({ uri, startMs, endMs })),
    speed: edit.speed, volume: edit.volume, fill: edit.fill, mirror: edit.mirror, motion: edit.motion,
    matrix: isNeutral(adjust) ? null : colourMatrix(adjust),
    music: edit.music && { uri: edit.music.uri, startMs: edit.music.startMs, durationMs: Math.floor(edit.music.durationMs), volume: edit.music.volume },
    // While editing, the app draws the text itself so it can be dragged.
    labels: forExport ? edit.labels.map(({ text, x, y, size, color, box }) => ({ text, x, y, size, color: androidColour(color), box, font: LABEL_FONT })) : [],
  });
}
