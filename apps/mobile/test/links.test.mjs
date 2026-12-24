import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const ts = createRequire(import.meta.url)("typescript");
const { outputText } = ts.transpileModule(readFileSync(new URL("../src/links.ts", import.meta.url), "utf8"), { compilerOptions: { module: "ESNext", target: "ES2022" } });
const { toRow, toUrl, networkOf } = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

test("names become addresses and come back as names", () => {
  for (const [network, value, url] of [["instagram", "@sara.h", "https://instagram.com/sara.h"], ["tiktok", "abo_samra", "https://www.tiktok.com/@abo_samra"], ["snapchat", "sara", "https://www.snapchat.com/add/sara"]]) {
    assert.equal(toUrl({ network, value }), url);
    assert.deepEqual(toRow(url), { network, value: value.replace("@", "") });
  }
});

test("whole addresses are kept, wrong ones are refused", () => {
  assert.equal(toUrl({ network: "youtube", value: "https://youtube.com/watch?v=abc" }), "https://youtube.com/watch?v=abc");
  assert.equal(toUrl({ network: "instagram", value: "instagram.com/sara" }), "https://instagram.com/sara");
  assert.equal(toUrl({ network: "site", value: "alaya.business" }), "https://alaya.business");
  assert.equal(toUrl({ network: "site", value: "  " }), null);
  for (const row of [{ network: "site", value: "no spaces allowed.com x" }, { network: "site", value: "word" }, { network: "instagram", value: "two words" }]) assert.equal(toUrl(row), undefined);
  assert.equal(networkOf("https://fakeinstagram.com/x").key, "site");
  assert.equal(networkOf("https://m.facebook.com/x").key, "facebook");
});
