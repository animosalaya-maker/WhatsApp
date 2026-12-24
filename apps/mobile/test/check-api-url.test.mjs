import test from "node:test";
import assert from "node:assert/strict";
import { problemWith } from "../scripts/check-api-url.mjs";

test("accepts a public HTTPS API address", () => {
  assert.equal(problemWith("https://api.wasl.test/api"), null);
  assert.equal(problemWith("https://api.wasl.test/api/"), null);
});

test("rejects addresses that cannot work on a phone", () => {
  for (const value of [undefined, "", "nope", "http://api.wasl.test/api", "https://localhost/api", "https://10.0.2.2/api",
    "https://api.example.com/api", "https://api.wasl.test", "https://u:p@api.wasl.test/api"]) {
    assert.ok(problemWith(value), String(value));
  }
});
