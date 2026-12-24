const test = require("node:test");
const assert = require("node:assert/strict");
const { assertProductionConfig, trustedProxyHops } = require("../dist/config.js");

test("production refuses to start without its required settings", () => {
  assert.throws(() => assertProductionConfig({ NODE_ENV: "production" }), /DATABASE_URL, MEDIA_STORAGE_DIR/);
  assert.doesNotThrow(() => assertProductionConfig({ NODE_ENV: "development" }));
});

test("forwarded client addresses are ignored unless a proxy is configured", () => {
  assert.equal(trustedProxyHops({}), 0);
  assert.equal(trustedProxyHops({ TRUST_PROXY_HOPS: "1" }), 1);
  assert.throws(() => trustedProxyHops({ TRUST_PROXY_HOPS: "yes" }));
});
