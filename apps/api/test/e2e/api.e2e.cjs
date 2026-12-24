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
/** The smallest structure of a complete MP4 file. */
function mp4(durationMs) {
  const box = (type, ...parts) => { const body = Buffer.concat(parts); const head = Buffer.alloc(8); head.writeUInt32BE(body.length + 8); head.write(type, 4, "latin1"); return Buffer.concat([head, body]); };
  const header = Buffer.alloc(100);
  header.writeUInt32BE(1000, 12); header.writeUInt32BE(durationMs, 16);
  return Buffer.concat([box("ftyp", Buffer.from("isom\0\0\2\0isommp41", "latin1")), box("mdat", Buffer.alloc(6000, 7)), box("moov", box("mvhd", header))]);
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

  await t.test("status, links and phone on another person's profile", async () => {
    const view = (viewer, target) => call(`/people/${target.waslId}`, { token: viewer.token });
    const save = (body) => call("/me/profile", { method: "PATCH", token: alice.token, body });
    assert.equal((await save({ phone: "+90 (555) 123-45-67", links: ["https://example.com/me"], bio: "hi" })).data.phone, "+905551234567");
    assert.equal((await save({ phone: "abc" })).status, 400);
    assert.equal((await save({ links: ["javascript:alert(1)"] })).status, 400);
    const text = await call("/statuses", { method: "POST", token: alice.token, body: { body: "  first status " } });
    assert.equal(text.status, 201, JSON.stringify(text.data));
    const form = new FormData();
    form.append("body", "with picture");
    form.append("file", new Blob([Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)])]), "s.png");
    const picture = await call("/statuses", { method: "POST", token: alice.token, body: form });
    assert.equal((await call(picture.data.imageUrl, { token: bob.token })).status, 200);
    assert.equal((await call("/statuses", { method: "POST", token: alice.token, body: { body: "  " } })).status, 400);

    const seen = (await view(bob, alice)).data;
    assert.equal(seen.username, `al_${run}`);
    assert.equal(seen.phone, "+905551234567");
    assert.deepEqual(seen.links, ["https://example.com/me"]);
    assert.deepEqual(seen.statuses.map((s) => s.body), ["first status", "with picture"]);
    assert.equal(seen.conversationId, chat);
    assert.equal((await call("/statuses", { token: bob.token })).data.people[0].statuses.length, 2);
    assert.equal((await call("/statuses", { token: alice.token })).data.mine.length, 2);

    // A stranger who only opened a chat learns neither the phone number nor the statuses.
    const mallory = (await register("mallory")).data;
    await call("/conversations/direct", { method: "POST", token: mallory.session.token, body: { username: `al_${run}` } });
    const stranger = (await call(`/people/${alice.waslId}`, { token: mallory.session.token })).data;
    assert.equal(stranger.phone, null);
    assert.deepEqual(stranger.statuses, []);
    assert.deepEqual((await call("/statuses", { token: mallory.session.token })).data.people, []);

    await call("/safety/privacy", { method: "PATCH", token: alice.token, body: { phoneVisibility: "NOBODY" } });
    assert.equal((await view(bob, alice)).data.phone, null);
    assert.equal((await call(`/statuses/${text.data.id}`, { method: "DELETE", token: bob.token })).status, 404);
    assert.equal((await call(`/statuses/${text.data.id}`, { method: "DELETE", token: alice.token })).status, 200);
    assert.equal((await view(bob, alice)).data.statuses.length, 1);
  });

  await t.test("voice and video calls", async () => {
    const a = connect(alice.token), b = connect(bob.token);
    sockets.push(a, b);
    await Promise.all([next(a, "messaging:ready"), next(b, "messaging:ready")]);
    const send = (socket, event, payload) => socket.emitWithAck(event, payload);

    let ring = next(b, "call:incoming");
    const started = await send(a, "call:start", { conversationId: chat, video: true });
    assert.equal(started.ok, true, JSON.stringify(started));
    assert.match(JSON.stringify(started.iceServers), /turn:/);
    const incoming = await ring;
    assert.equal(incoming.callId, started.callId);
    assert.equal(incoming.video, true);
    assert.equal((await send(a, "call:start", { conversationId: chat })).code, "ALREADY_IN_CALL");
    assert.equal((await send(b, "call:sync", {})).incoming.callId, started.callId);
    assert.equal((await send(a, "call:signal", { callId: started.callId, data: { x: 1 } })).code, "NOT_FOUND");

    const accepted = next(a, "call:accepted");
    assert.equal((await send(b, "call:accept", { callId: started.callId })).ok, true);
    await accepted;
    const relayed = next(b, "call:signal");
    await send(a, "call:signal", { callId: started.callId, data: { type: "offer", sdp: "v=0" } });
    assert.deepEqual((await relayed).data, { type: "offer", sdp: "v=0" });

    const eve = (await register("eavesdropper")).data.session.token;
    const e = connect(eve);
    sockets.push(e);
    await next(e, "messaging:ready");
    assert.equal((await send(e, "call:signal", { callId: started.callId, data: {} })).code, "NOT_FOUND");
    assert.equal((await send(e, "call:end", { callId: started.callId })).code, "NOT_FOUND");
    assert.equal((await send(e, "call:start", { conversationId: chat })).code, "NOT_FOUND");

    // Someone else calls meanwhile: it rings as a second call, and a third caller hears that the line is busy.
    const bobName = `bob_${run}`;
    const eveChat = (await call("/conversations/direct", { method: "POST", token: eve, body: { username: bobName } })).data.id;
    const waiting = next(b, "call:incoming");
    const other = await send(e, "call:start", { conversationId: eveChat, video: false });
    assert.deepEqual([other.ok, other.waiting], [true, true], JSON.stringify(other));
    assert.equal((await waiting).callId, other.callId);
    const both = await send(b, "call:sync", { callId: started.callId });
    assert.deepEqual([both.active, both.incoming.callId], [true, other.callId]);
    const third = (await register("third")).data.session.token;
    const f = connect(third);
    sockets.push(f);
    await next(f, "messaging:ready");
    const thirdChat = (await call("/conversations/direct", { method: "POST", token: third, body: { username: bobName } })).data.id;
    assert.equal((await send(f, "call:start", { conversationId: thirdChat })).code, "BUSY");
    assert.equal((await send(b, "call:accept", { callId: other.callId })).ok, true);
    const otherEnded = next(e, "call:ended");
    await send(b, "call:end", { callId: other.callId });
    await otherEnded;

    // The connection drops for a moment: the call survives and moves to the new connection.
    a.disconnect();
    const a2 = connect(alice.token);
    sockets.push(a2);
    await next(a2, "messaging:ready");
    assert.equal((await send(a2, "call:sync", { callId: started.callId })).active, true);
    const ended = next(b, "call:ended");
    await send(a2, "call:end", { callId: started.callId });
    assert.equal((await ended).reason, "ended");

    ring = next(b, "call:incoming");
    const second = await send(a2, "call:start", { conversationId: chat, video: false });
    await ring;
    const declined = next(a2, "call:ended");
    await send(b, "call:end", { callId: second.callId });
    assert.equal((await declined).reason, "declined");
    await new Promise((resolve) => setTimeout(resolve, 300));

    const mine = (await call("/calls", { token: alice.token })).data;
    assert.deepEqual(mine.map((c) => [c.outcome, c.outgoing, c.video]), [["DECLINED", true, false], ["ANSWERED", true, true]]);
    assert.ok(mine[1].durationMs >= 0);
    assert.equal((await call("/calls", { token: bob.token })).data[0].outgoing, false);

    b.disconnect();
    for (const socket of sockets) if (socket.auth.token === bob.token) socket.disconnect();
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal((await send(a2, "call:start", { conversationId: chat })).code, "OFFLINE");
    assert.equal((await call("/calls", { token: bob.token })).data[0].outcome, "MISSED");

    // With notifications registered the call goes out, and shows "ringing" only when the phone says so.
    assert.equal((await call("/push/token", { method: "POST", token: bob.token, body: { token: "short" } })).status, 400);
    assert.equal(Buffer.from((await call("/push/token", { method: "POST", token: bob.token, body: { token: "test-device-token-0123456789" } })).data.key, "base64").length, 32);
    const asleep = await send(a2, "call:start", { conversationId: chat, video: false });
    assert.deepEqual([asleep.ok, asleep.ringing], [true, false], JSON.stringify(asleep));
    assert.equal((await call(`/call-notice/${asleep.callId}`, { method: "POST", body: { key: "0".repeat(48), action: "decline" } })).status, 404);
    // Opening the app from the notification finds the call.
    const woken = connect(bob.token);
    sockets.push(woken);
    await next(woken, "messaging:ready");
    assert.equal((await send(woken, "call:sync", {})).incoming.callId, asleep.callId);
    await send(a2, "call:end", { callId: asleep.callId });
    const identity = (await call("/identity/.well-known/openid-configuration")).data;
    assert.equal(identity.jwks_uri, `${identity.issuer}/jwks`);
    const [key] = (await call("/identity/jwks")).data.keys;
    assert.deepEqual([key.kty, key.alg, key.d, key.p], ["RSA", "RS256", undefined, undefined]);
  });

  await t.test("chat tools: library, search, saved messages, lists, disappearing and clearing", async () => {
    const say = (token, body) => call(`/conversations/${chat}/messages`, { method: "POST", token, body: { body } });
    const link = await say(alice.token, "Look at https://example.com/offer 100%");
    const details = async (token = bob.token) => (await call(`/conversations/${chat}/details`, { token })).data;
    const before = await details();
    assert.ok(before.counts.links >= 1 && before.counts.media >= 1 && before.recent.length >= 1, JSON.stringify(before.counts));
    assert.equal((await call(`/conversations/${chat}/library?kind=links`, { token: bob.token })).data.items[0].id, link.data.id);
    assert.equal((await call(`/conversations/${chat}/library?kind=other`, { token: bob.token })).status, 400);
    assert.deepEqual((await call(`/conversations/${chat}/search?q=${encodeURIComponent("100%")}`, { token: bob.token })).data.items.map((m) => m.id), [link.data.id]);
    assert.deepEqual((await call(`/conversations/${chat}/search?q=${encodeURIComponent("%%")}`, { token: bob.token })).data.items, []);

    assert.equal((await call(`/conversations/${chat}/messages/${link.data.id}/star`, { method: "PUT", token: bob.token })).data.starred, true);
    assert.equal((await call(`/conversations/${chat}/starred`, { token: bob.token })).data.items.length, 1);
    assert.equal((await call(`/conversations/${chat}/starred`, { token: alice.token })).data.items.length, 0);
    assert.equal((await call(`/conversations/${chat}/messages`, { token: bob.token })).data.items.at(-1).starred, true);

    const set = await call(`/conversations/${chat}/preferences`, { method: "PATCH", token: bob.token, body: { pinned: true, archived: true, muteSeconds: 28800, saveMedia: true, lists: ["Work"] } });
    assert.equal(set.status, 200);
    assert.ok(set.data.pinnedAt && set.data.archived && set.data.mutedUntil && set.data.saveMedia);
    const row = (await call("/conversations", { token: bob.token })).data.find((item) => item.id === chat);
    assert.deepEqual([row.lists, row.archived, row.self], [["Work"], true, false]);
    assert.equal((await call("/conversations", { token: alice.token })).data.find((item) => item.id === chat).archived, false);
    assert.equal((await call(`/conversations/${chat}/preferences`, { method: "PATCH", token: bob.token, body: { muteSeconds: 5 } })).status, 400);

    assert.deepEqual((await call(`/conversations/${chat}/rules`, { method: "PATCH", token: bob.token, body: { disappearSeconds: 604800, restricted: true } })).data, { disappearSeconds: 604800, restricted: true });
    assert.equal((await details(alice.token)).disappearSeconds, 604800);
    await call(`/conversations/${chat}/rules`, { method: "PATCH", token: alice.token, body: { disappearSeconds: 0, restricted: false } });

    const mine = (await call("/conversations/direct", { method: "POST", token: bob.token, body: { username: `bob_${run}` } })).data.id;
    await call(`/conversations/${mine}/messages`, { method: "POST", token: bob.token, body: { body: "Buy milk" } });
    assert.equal((await call("/conversations", { token: bob.token })).data.find((item) => item.id === mine).self, true);

    const stranger = (await register("curious")).data.session.token;
    for (const path of ["details", "starred", "search?q=look", "library?kind=media"]) assert.equal((await call(`/conversations/${chat}/${path}`, { token: stranger })).status, 404, path);

    assert.equal((await call(`/conversations/${chat}/clear`, { method: "POST", token: bob.token })).status, 201);
    assert.equal((await call(`/conversations/${chat}/messages`, { token: bob.token })).data.items.length, 0);
    assert.ok((await call(`/conversations/${chat}/messages`, { token: alice.token })).data.items.length > 0);
    const cleared = (await call("/conversations", { token: bob.token })).data.find((item) => item.id === chat);
    assert.deepEqual([cleared.lastMessage, cleared.unreadCount], [null, 0]);
    await call(`/conversations/${chat}/preferences`, { method: "PATCH", token: bob.token, body: { archived: false, pinned: false, muteSeconds: 0 } });
  });

  await t.test("reels: upload in pieces, watch, like, comment, follow, report, delete", async () => {
    const clip = mp4(15_000);
    const piece = (token, id, offset, data) => fetch(`${BASE}/reels/uploads/${id}?offset=${offset}`, { method: "PUT", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream", "X-Forwarded-For": `203.0.113.${address++}` }, body: data });
    const begin = async (token) => (await call("/reels/uploads", { method: "POST", token })).data.uploadId;
    const cover = Buffer.from("ffd8ffe000104a46494600010100000100010000ffd9", "hex");
    const publish = (token, uploadId, extra = {}) => {
      const form = new FormData();
      for (const [key, value] of Object.entries({ uploadId, caption: "رحلة #حلب", width: "720", height: "1280", ...extra })) form.append(key, value);
      form.append("cover", new Blob([cover], { type: "image/jpeg" }), "cover.jpg");
      return call("/reels", { method: "POST", token, body: form });
    };

    assert.equal((await call("/reels")).status, 401);
    const upload = await begin(alice.token);
    assert.equal((await piece(alice.token, upload, 0, clip.subarray(0, 1000))).status, 200);
    assert.equal((await publish(alice.token, upload)).status, 400, "an incomplete video is refused");
    assert.equal((await piece(bob.token, upload, 1000, clip.subarray(1000))).status, 404, "another person cannot continue the upload");
    const wrong = await piece(alice.token, upload, 5000, clip.subarray(1000));
    assert.deepEqual([wrong.status, (await wrong.json()).received], [409, 1000]);
    assert.equal((await piece(alice.token, upload, 0, clip.subarray(0, 1000))).status, 200, "repeating a piece is harmless");
    assert.equal((await (await piece(alice.token, upload, 1000, clip.subarray(1000))).json()).received, clip.length);
    assert.equal((await piece(alice.token, upload, clip.length, Buffer.alloc(4 * 1024 * 1024 + 1))).status, 413);
    assert.equal((await publish(bob.token, upload)).status, 404);
    assert.equal((await publish(alice.token, "../../etc/passwd")).status, 404);
    const posted = await publish(alice.token, upload);
    assert.equal(posted.status, 201, JSON.stringify(posted.data));
    const id = posted.data.id;

    const long = await begin(alice.token);
    await piece(alice.token, long, 0, mp4(90_000));
    assert.equal((await publish(alice.token, long)).status, 400, "longer than a minute");

    const seen = async (token, query = "") => (await call(`/reels${query}`, { token })).data.items;
    const [reel] = await seen(bob.token);
    assert.deepEqual([reel.id, reel.caption, reel.durationMs, reel.mine, reel.author.waslId, reel.author.following], [id, "رحلة #حلب", 15_000, false, alice.waslId, false]);
    const part = await fetch(BASE + reel.videoUrl, { headers: { Authorization: `Bearer ${bob.token}`, Range: "bytes=100-199" } });
    assert.equal(part.status, 206);
    assert.equal(part.headers.get("content-type"), "video/mp4");
    assert.deepEqual(Buffer.from(await part.arrayBuffer()), clip.subarray(100, 200));
    assert.equal((await fetch(BASE + reel.coverUrl)).status, 401);

    for (let i = 0; i < 2; i += 1) {
      assert.equal((await call(`/reels/${id}/like`, { method: "PUT", token: bob.token })).data.likes, 1);
      await call(`/reels/${id}/view`, { method: "POST", token: bob.token });
    }
    await call(`/reels/${id}/view`, { method: "POST", token: alice.token });
    await call(`/reels/${id}/save`, { method: "PUT", token: bob.token });
    const comment = await call(`/reels/${id}/comments`, { method: "POST", token: bob.token, body: { body: " جميل " } });
    assert.deepEqual([comment.status, comment.data.body, comment.data.canDelete], [201, "جميل", true]);
    assert.equal((await call(`/reels/${id}/comments`, { method: "POST", token: bob.token, body: { body: " " } })).status, 400);
    const [again] = await seen(bob.token, "?feed=saved");
    assert.deepEqual([again.likes, again.comments, again.views, again.liked, again.saved], [1, 1, 1, true, true]);
    assert.equal((await call(`/reels/${id}/like`, { method: "DELETE", token: bob.token })).data.likes, 0);
    assert.equal((await call(`/reels/${id}/comments`, { token: alice.token })).data.items[0].canDelete, true);
    assert.equal((await call(`/reels/${id}/comments/${comment.data.id}`, { method: "DELETE", token: alice.token })).status, 200);

    assert.equal((await seen(bob.token, "?feed=following")).length, 0);
    assert.equal((await call(`/people/${alice.waslId}/follow`, { method: "PUT", token: bob.token })).data.following, true);
    assert.equal((await call(`/people/${bob.waslId}/follow`, { method: "PUT", token: bob.token })).status, 400);
    assert.equal((await seen(bob.token, "?feed=following"))[0].author.following, true);
    assert.equal((await seen(bob.token, "?feed=trending"))[0].id, id);
    const page = (await call(`/reels/by/${alice.waslId}`, { token: bob.token })).data;
    assert.deepEqual([page.items.length, page.stats], [1, { reels: 1, followers: 1, following: 0, followedByMe: true }]);

    await call("/safety/blocks", { method: "POST", token: alice.token, body: { targetWaslId: bob.waslId } });
    assert.equal((await seen(bob.token)).length, 0);
    assert.equal((await call(`/reels/${id}/video`, { token: bob.token })).status, 404);
    await call(`/safety/blocks/${bob.waslId}`, { method: "DELETE", token: alice.token });
    assert.equal((await seen(bob.token)).length, 1);

    assert.equal((await call(`/reels/${id}/report`, { method: "POST", token: alice.token, body: {} })).status, 400);
    assert.equal((await call(`/reels/${id}/report`, { method: "POST", token: bob.token, body: { reason: "SPAM" } })).status, 201);
    assert.equal((await seen(bob.token)).length, 0, "a reported reel disappears for the reporter");
    assert.equal((await seen(alice.token)).length, 1);
    assert.equal((await call(`/reels/${id}`, { method: "DELETE", token: bob.token })).status, 404);
    assert.equal((await call(`/reels/${id}`, { method: "DELETE", token: alice.token })).status, 200);
    assert.equal((await call(`/reels/${id}/video`, { token: alice.token })).status, 404);
  });

  await t.test("blocking stops messages", async () => {
    await call("/safety/blocks", { method: "POST", token: bob.token, body: { targetWaslId: alice.waslId } });
    assert.equal((await call(`/conversations/${chat}/messages`, { method: "POST", token: alice.token, body: { body: "x" } })).status, 404);
    const blockedView = (await call(`/people/${bob.waslId}`, { token: alice.token })).data;
    assert.deepEqual([blockedView.displayName, blockedView.lastSeenAt, blockedView.blockedByMe], [null, null, false]);
    assert.equal((await call(`/people/${alice.waslId}`, { token: bob.token })).data.blockedByMe, true);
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

  await t.test("account: password, email, privacy, badge and deletion", async () => {
    const carol = (await register("carol")).data, token = carol.session.token, email = `carol-${run}@example.com`;
    const login = (address, secret) => call("/auth/login", { method: "POST", body: { email: address, password: secret } });
    const other = (await login(email, password)).data.session.token;
    const account = (path, body, as = token, method = "POST") => call(`/account${path}`, { method, token: as, body });
    assert.deepEqual([(await call("/account", { token })).data.email, (await call("/account", { token })).data.hasPassword], [email, true]);

    const fresh = randomUUID();
    assert.equal((await account("/password", { current: "wrong-password", next: fresh })).status, 403);
    assert.equal((await account("/password", { current: password, next: "short" })).status, 400);
    assert.equal((await account("/password", { current: password, next: fresh })).data.signedOut, 1);
    assert.equal((await call("/me", { token: other })).status, 401, "other devices are signed out");
    assert.equal((await call("/me", { token })).status, 200);
    assert.equal((await login(email, password)).status, 401);
    assert.equal((await account("/email", { password: fresh, email: `bob-${run}@example.com` })).status, 409);
    assert.equal((await account("/email", { password: fresh, email: `Carol2-${run}@example.com` })).data.email, `carol2-${run}@example.com`);
    assert.equal((await login(`carol2-${run}@example.com`, fresh)).status, 201);

    const chat = (await call("/conversations/direct", { method: "POST", token: bob.token, body: { username: `carol_${run}` } })).data.id;
    const caller = connect(bob.token), callee = connect(token);
    sockets.push(caller, callee);
    await Promise.all([next(caller, "messaging:ready"), next(callee, "messaging:ready")]);
    const ring = async () => { const result = await caller.timeout(5000).emitWithAck("call:start", { conversationId: chat, video: false }); if (result.callId) await caller.timeout(5000).emitWithAck("call:end", { callId: result.callId }); return result.code ?? "OK"; };
    const privacy = (body) => call("/safety/privacy", { method: "PATCH", token, body });
    assert.equal(await ring(), "OK");
    assert.equal((await privacy({ callVisibility: "CONTACTS" })).data.callVisibility, "CONTACTS");
    assert.equal(await ring(), "NOT_ALLOWED", "a stranger cannot call");
    await call(`/conversations/${chat}/messages`, { method: "POST", token, body: { body: "hello" } });
    assert.equal(await ring(), "OK", "someone she has written to can");
    await privacy({ callVisibility: "NOBODY" });
    assert.equal(await ring(), "NOT_ALLOWED");

    const status = new FormData(); status.append("body", "hi");
    await call("/statuses", { method: "POST", token, body: status });
    const seen = async () => (await call("/statuses", { token: bob.token })).data.people.some((person) => person.waslId === carol.user.waslId);
    assert.equal(await seen(), true);
    await privacy({ statusVisibility: "NOBODY" });
    assert.equal(await seen(), false);
    assert.equal((await privacy({ statusVisibility: "EVERYONE" })).status, 400);

    assert.equal((await account("/badge", { fullName: "Carol C", category: "PRESIDENT" })).status, 400);
    assert.equal((await account("/badge", { fullName: "Carol C", category: "CREATOR" })).data.status, "PENDING");
    assert.equal((await account("/badge", { fullName: "Carol C", category: "CREATOR" })).status, 409);
    assert.equal((await call("/account/badge/requests", { token })).status, 404, "only the owner reviews");
    assert.equal((await call("/me", { token })).data.owner, false);

    assert.equal((await account("", { password: "wrong-password" }, token, "DELETE")).status, 403);
    assert.equal((await account("", { password: fresh }, token, "DELETE")).status, 200);
    assert.equal((await call("/me", { token })).status, 401);
    assert.equal((await login(`carol2-${run}@example.com`, fresh)).status, 401);
    assert.equal((await call(`/people/${carol.user.waslId}`, { token: bob.token })).status, 404);
    assert.equal((await call("/conversations", { token: bob.token })).status, 200);
    assert.equal((await call(`/auth/username-available?username=carol_${run}`)).data.available, true);
  });
});
