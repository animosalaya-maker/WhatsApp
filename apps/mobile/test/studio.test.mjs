import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const ts = createRequire(import.meta.url)("typescript");
const { outputText } = ts.transpileModule(readFileSync(new URL("../src/studio.ts", import.meta.url), "utf8"), { compilerOptions: { module: "ESNext", target: "ES2022" } });
const s = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

const clip = (id, startMs, endMs, sourceMs = 10_000) => ({ id, uri: id, sourceMs, startMs, endMs });
const edit = (clips, extra) => ({ ...s.EMPTY_EDIT, clips, ...extra });
const paint = (adjust, [r, g, b]) => { const m = s.colourMatrix({ ...s.NEUTRAL, ...adjust }); return [0, 1, 2].map(i => m[i] * r + m[i + 4] * g + m[i + 8] * b + m[i + 12]); };
const close = (actual, expected) => actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-9, `${actual} vs ${expected}`));

test("colour corrections", () => {
  close(paint({}, [0.2, 0.5, 0.9]), [0.2, 0.5, 0.9]);
  const [r, g, b] = paint({ saturation: -1 }, [0.9, 0.1, 0.4]);
  close([g, b], [r, r]);
  close(paint({ contrast: 1 }, [0.5, 0.5, 0.5]), [0.5, 0.5, 0.5]);
  assert.ok(paint({ warmth: 1 }, [0.5, 0.5, 0.5])[0] > paint({ warmth: 1 }, [0.5, 0.5, 0.5])[2]);
  assert.equal(JSON.parse(s.toProject(edit([clip("a", 0, 1000)]), false)).matrix, null);
  const both = s.combined({ filter: "mono", adjust: { ...s.NEUTRAL, saturation: -1 } });
  assert.equal(both.saturation, -1);
});

test("time, splitting and trimming", () => {
  const value = edit([clip("a", 1000, 3000), clip("b", 500, 4500)], { speed: 2 });
  assert.equal(s.sourceLength(value), 6000);
  assert.equal(s.finalLength(value), 3000);
  assert.deepEqual(s.clipAt(value, 2500), { index: 1, startsAt: 2000, sourceMs: 1000 });
  assert.equal(s.clipAt(value, 99_999).sourceMs, 4500);
  const parts = s.split(value, 3000, "c").clips;
  assert.deepEqual(parts.map(item => [item.id, item.startMs, item.endMs]), [["a", 1000, 3000], ["b", 500, 1500], ["c", 1500, 4500]]);
  assert.equal(s.split(value, 100, "c"), null);
  assert.deepEqual([s.trim(clip("a", 0, 5000), "start", 9000).startMs, s.trim(clip("a", 0, 5000), "end", 99_000).endMs, s.trim(clip("a", 0, 5000), "start", -5).startMs], [4500, 10_000, 0]);
  assert.deepEqual(s.move([1, 2, 3], 2, -1), [1, 3, 2]);
  assert.deepEqual(s.move([1, 2, 3], 0, -1), [1, 2, 3]);
});

test("the finished video carries the text, the preview does not", () => {
  const value = edit([clip("a", 0, 1000)], { labels: [{ id: "l", text: "مرحبا", x: 0.5, y: 0.5, size: 0.1, color: "#ffffff", box: 0 }] });
  assert.deepEqual(JSON.parse(s.toProject(value, false)).labels, []);
  const [label] = JSON.parse(s.toProject(value, true)).labels;
  assert.equal(label.color, -1);
  assert.equal(s.androidColour("#030709"), 0xff030709 | 0);
});
