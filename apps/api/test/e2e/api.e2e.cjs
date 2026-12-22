// Black-box test of a running API with a real PostgreSQL database.
// Creates throwaway accounts: never point it at production.
// The API must run with TRUST_PROXY_HOPS=1 so each step can use its own client address.
const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { io } = require("socket.io-client");

const BASE = process.env.E2E_API_URL;
if (!BASE) throw new Error("Set E2E_API_URL, for example http://127.0.0.1:4000/api");
const run = randomUUID().slice(0, 8);
const password = randomUUID();
let address = 1;

async function call(path, { token, ip = `203.0.113.${address++}`, body, ...init } = {}) {
  const response = await fetch(BASE + path, {
    ...init,
    headers: {
      "X-Forwarded-For": ip,
      ...(body && !(body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body instanceof FormData ? body : body && JSON.stringify(body),
  });
  const text = await response.text();
  let data = text;
  try { data = JSON.parse(text); } catch {}
  return { status: response.status, data, headers: response.headers };
}
const register = (name) => call("/auth/register", { method: "POST", body: { email: `${name}-${run}@example.com`, password, displayName: name, username: `${name}_${run}` } });
const next = (socket, event, ms = 5000) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`No ${event} within ${ms} ms`)), ms);
  socket.once(event, (payload) => { clearTimeout(timer); resolve(payload); });
});
const connect = (token) => io(BASE.replace(/\/api$/, "") + "/messaging", { auth: { token }, transports: ["websocket"], reconnection: false });

test("WASL API end to end", async (t) => {
  let alice, bob, chat;
  const sockets = [];
  t.after(() => sockets.forEach((socket) => socket.disconnect()));

  await t.test("health and database readiness", async () => {
    assert.equal((await call("/health")).data.status, "ok");
    assert.equal((await call("/health/ready")).data.database, "ok");
  });

  await t.test("registration", async () => {
    const a = await register("alice");
    assert.equal(a.status, 201, JSON.stringify(a.data));
    alice = { token: a.data.session.token, ...a.data.user };
    const b = await register("bob");
    bob = { token: b.data.session.token, ...b.data.user };
    assert.match(alice.waslId, /^WASL-[A-F0-9]{12}$/);
    assert.ok(!JSON.stringify(a.data).includes("scrypt"));
    assert.equal((await register("alice")).status, 409);
    assert.equal(alice.profile.username, `alice_${run}`);
  });

  await t.test("usernames are unique regardless of letter case", async () => {
    const available = async (name) => (await call(`/auth/username-available?username=${encodeURIComponent(name)}`)).data.available;
    assert.equal(await available(`free_${run}`), true);
    assert.equal(await available(`ALICE_${run}`), false);
    const signUp = (n, username) => call("/auth/register", { method: "POST", body: { email: `u${n}-${run}@example.com`, password, displayName: "xx", username } });
    const taken = await signUp(1, `@Alice_${run}`);
    assert.equal(taken.status, 409);
    assert.equal(taken.data.message, "This username is already taken.");
    for (const bad of ["ab", "abcd", "has space", "اسم"]) assert.equal((await signUp(2, bad)).status, 400, bad);
    for (const reserved of ["admin", "facebook_help", "Cristiano_Ronaldo", "inst4gram", "messi10", "12345"]) {
      assert.equal(await available(reserved), false, reserved);
      assert.equal((await signUp(2, reserved)).status, 409, reserved);
      assert.equal((await call("/me/profile", { method: "PATCH", token: bob.token, body: { username: reserved } })).status, 409, reserved);
    }
    const race = await Promise.all([signUp(3, `race_${run}`), signUp(4, `race_${run}`)]);
    assert.deepEqual(race.map((r) => r.status).sort(), [201, 409]);
    const rename = (username) => call("/me/profile", { method: "PATCH", token: bob.token, body: { username } });
    assert.equal((await rename(`alice_${run}`)).status, 409);
    assert.equal((await rename(null)).status, 400);
  });

  await t.test("invalid input is rejected", async () => {
    const bad = (body) => call("/auth/register", { method: "POST", body });
    assert.equal((await bad({ email: "nope", password, displayName: "xx" })).status, 400);
    assert.equal((await bad({ email: `s-${run}@example.com`, password: "short", displayName: "xx" })).status, 400);
    assert.equal((await bad({ email: `s-${run}@example.com`, password, displayName: "   " })).status, 400);
    assert.equal((await bad({ email: `s-${run}@example.com`, password, displayName: "xx", role: "admin" })).status, 400);
  });

  await t.test("login and persistent authenticated session", async () => {
    const login = (pw) => call("/auth/login", { method: "POST", body: { email: ` ALICE-${run}@example.com `, password: pw } });
    assert.equal((await login("wrong-password")).status, 401);
    const ok = await login(password);
    assert.equal(ok.status, 201);
    for (let i = 0; i < 2; i += 1) {
      const me = await call("/me", { token: ok.data.session.token });
      assert.equal(me.data.waslId, alice.waslId);
    }
    assert.equal((await call("/me")).status, 401);
    assert.equal((await call("/me", { token: "forged" })).status, 401);
  });

  await t.test("auth is rate limited per client address, not globally", async () => {
    const attempt = (ip) => call("/auth/login", { method: "POST", ip, body: { email: `x-${run}@example.com`, password } });
    for (let i = 0; i < 5; i += 1) assert.equal((await attempt("198.51.100.1")).status, 401);
    assert.equal((await attempt("198.51.100.1")).status, 429);
    assert.equal((await attempt("198.51.100.2")).status, 401);
  });

  await t.test("profile update", async () => {
    const patch = await call("/me/profile", { method: "PATCH", token: alice.token, body: { username: `Al_${run}`, bio: "hi" } });
    assert.equal(patch.data.username, `al_${run}`);
  });

  await t.test("direct chat, live delivery, edit and delete", async () => {
    const created = await call("/conversations/direct", { method: "POST", token: alice.token, body: { username: `@Bob_${run}` } });
    assert.equal(created.status, 201, JSON.stringify(created.data));
    chat = created.data.id;
    const direct = (body) => call("/conversations/direct", { method: "POST", token: alice.token, body });
    assert.equal((await direct({ targetWaslId: bob.waslId })).data.id, chat);
    assert.equal((await direct({ username: `nobody_${run}` })).status, 404);
    assert.equal((await direct({})).status, 400);
    const socket = connect(bob.token);
    sockets.push(socket);
    await next(socket, "messaging:ready");
    const messages = `/conversations/${chat}/messages`;

    const activity = next(socket, "conversation:activity");
    const first = await call(messages, { method: "POST", token: alice.token, body: { body: "  مرحبا  " } });
    assert.equal(first.data.body, "مرحبا");
    assert.equal((await activity).conversationId, chat);

    assert.equal((await socket.emitWithAck("conversation:join", { conversationId: chat })).ok, true);
    const live = next(socket, "message:new");
    await call(messages, { method: "POST", token: alice.token, body: { body: "second" } });
    assert.equal((await live).body, "second");

    assert.equal((await call(messages, { method: "POST", token: alice.token, body: { body: "   " } })).status, 400);
    assert.equal((await call(`${messages}/${first.data.id}`, { method: "PATCH", token: bob.token, body: { body: "x" } })).status, 404);
    const updated = next(socket, "message:updated");
    await call(`${messages}/${first.data.id}`, { method: "PATCH", token: alice.token, body: { body: "edited" } });
    assert.equal((await updated).body, "edited");
    const deleted = next(socket, "message:deleted");
    await call(`${messages}/${first.data.id}`, { method: "DELETE", token: alice.token });
    assert.equal((await deleted).id, first.data.id);
    assert.deepEqual((await call(messages, { token: bob.token })).data.items.map((m) => m.body), ["second"]);
  });

  await t.test("attachments keep their name and stay private", async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(32)]);
    const form = new FormData();
    form.append("file", new Blob([png], { type: "image/png" }), "IMG_2026.png");
    const up = await call(`/conversations/${chat}/attachments`, { method: "POST", token: alice.token, body: form });
    assert.equal(up.status, 201, JSON.stringify(up.data));
    assert.equal(up.data.attachment.originalName, "IMG_2026.png");
    const path = `/conversations/${chat}/attachments/${up.data.attachment.id}`;
    const down = await call(path, { token: bob.token });
    assert.equal(down.status, 200);
    assert.equal(down.headers.get("content-type"), "image/png");
    const eve = (await register("eve")).data.session.token;
    assert.equal((await call(path, { token: eve })).status, 404);
    const text = new FormData();
    text.append("file", new Blob(["<script>"], { type: "image/png" }), "x.png");
    assert.equal((await call(`/conversations/${chat}/attachments`, { method: "POST", token: alice.token, body: text })).status, 400);
  });

  await t.test("voice messages", async () => {
    const voice = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypmp42"), Buffer.alloc(64)]);
    const send = (bytes, durationMs) => {
      const form = new FormData();
      if (durationMs !== undefined) form.append("durationMs", String(durationMs));
      form.append("file", new Blob([bytes], { type: "audio/mp4" }), "voice.m4a");
      return call(`/conversations/${chat}/attachments`, { method: "POST", token: alice.token, body: form });
    };
    const sent = await send(voice, 3200);
    assert.equal(sent.status, 201, JSON.stringify(sent.data));
    assert.equal(sent.data.attachment.mimeType, "audio/mp4");
    assert.equal(sent.data.attachment.durationMs, 3200);
    assert.equal((await send(voice)).status, 400);
    assert.equal((await send(voice, -1)).status, 400);
    assert.equal((await send(Buffer.from("not audio at all"), 1000)).status, 400);
  });

  await t.test("unread count, read state, favorites and presence", async () => {
    const mine = async (user) => (await call("/conversations", { token: user.token })).data.find((row) => row.id === chat);
    assert.equal((await mine(alice)).unreadCount, 0);
    assert.ok((await mine(bob)).unreadCount >= 3);
    assert.equal((await mine(bob)).lastMessage.attachments[0].durationMs, 3200);
    const socket = connect(bob.token);
    sockets.push(socket);
    await next(socket, "messaging:ready");
    assert.equal((await socket.emitWithAck("message:read", { conversationId: chat })).ok, true);
    assert.equal((await mine(bob)).unreadCount, 0);
    assert.ok((await mine(alice)).peerReadAt);
    assert.equal((await call(`/conversations/${chat}/presence`, { token: alice.token })).data.online, true);
    await call("/safety/privacy", { method: "PATCH", token: bob.token, body: { lastSeenVisibility: "NOBODY", readReceipts: false } });
    assert.deepEqual((await call(`/conversations/${chat}/presence`, { token: alice.token })).data, { online: false, lastSeenAt: null });
    assert.equal((await mine(alice)).peerReadAt, null);
    await call(`/conversations/${chat}/preferences`, { method: "PATCH", token: alice.token, body: { favorite: true } });
    assert.equal((await mine(alice)).favorite, true);
    assert.equal((await mine(bob)).favorite, false);
  });

  await t.test("profile pictures", async () => {
    const upload = (bytes, kind = "avatar") => {
      const form = new FormData();
      form.append("file", new Blob([bytes]), "me.png");
      return call(`/me/images/${kind}`, { method: "POST", token: alice.token, body: form });
    };
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
    const first = (await upload(png)).data.avatarUrl;
    assert.match(first, /^\/media\/profile\/[0-9a-f-]{36}\.png$/);
    assert.equal((await call(first, { token: bob.token })).status, 200);
    assert.equal((await call(first)).status, 401);
    const second = (await upload(png)).data.avatarUrl;
    assert.equal((await call(first, { token: bob.token })).status, 404);
    assert.equal((await call(second, { token: bob.token })).status, 200);
    assert.ok((await upload(png, "cover")).data.coverUrl);
    assert.equal((await upload(Buffer.from("<svg/>"))).status, 400);
    assert.equal((await upload(png, "other")).status, 404);
    assert.equal((await call("/me/profile", { method: "PATCH", token: alice.token, body: { avatarUrl: "https://tracker.invalid/x" } })).status, 400);
  });

  await t.test("blocking stops messages", async () => {
    await call("/safety/blocks", { method: "POST", token: bob.token, body: { targetWaslId: alice.waslId } });
    assert.equal((await call(`/conversations/${chat}/messages`, { method: "POST", token: alice.token, body: { body: "x" } })).status, 404);
    assert.equal((await call(`/safety/blocks/${alice.waslId}`, { method: "DELETE", token: bob.token })).status, 200);
  });

  await t.test("logout revokes the token and closes its live connection", async () => {
    const socket = connect(alice.token);
    sockets.push(socket);
    await next(socket, "messaging:ready");
    const closed = next(socket, "disconnect");
    assert.equal((await call("/sessions/current", { method: "DELETE", token: alice.token })).status, 204);
    await closed;
    assert.equal((await call("/me", { token: alice.token })).status, 401);
  });
});
