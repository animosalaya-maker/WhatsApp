const test = require("node:test");
const assert = require("node:assert/strict");
const { isOwner } = require("../dist/config.js");

test("only the configured WASL IDs are owners", () => {
  const env = { OWNER_WASL_IDS: " WASL-A1 , WASL-B2," };
  assert.deepEqual(["WASL-A1", "WASL-B2", "WASL-C3", ""].map((id) => isOwner(id, env)), [true, true, false, false]);
  assert.equal(isOwner("WASL-A1", {}), false);
  assert.equal(isOwner("", { OWNER_WASL_IDS: "" }), false);
});
