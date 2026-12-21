"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, Socket } from "socket.io-client";

type Profile = { displayName: string; username?: string | null; avatarUrl?: string | null };
type Attachment = { id: string; originalName: string; mimeType: string; size: number };
type Message = { id: string; senderId: string; body: string; createdAt: string; editedAt?: string | null; deletedAt?: string | null; attachment?: Attachment; attachments?: Attachment[] };
type Conversation = {
  id: string; type: string; updatedAt: string; peer?: { waslId: string; profile?: Profile | null } | null;
  lastMessage?: Message | null;
};
type Me = { id: string; waslId: string; profile?: Profile | null };
type PrivacySettings = { lastSeenVisibility: "EVERYONE" | "CONTACTS" | "NOBODY"; profileVisibility: "EVERYONE" | "CONTACTS" | "NOBODY"; aboutVisibility: "EVERYONE" | "CONTACTS" | "NOBODY"; readReceipts: boolean };
const API = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000").replace(/\/$/, "");

export default function Home() {
  const [token, setToken] = useState("");
  const [me, setMe] = useState<Me | null>(null);
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [active, setActive] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [targetId, setTargetId] = useState("");
  const [busy, setBusy] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(false);
  const [privacy, setPrivacy] = useState<PrivacySettings>({ lastSeenVisibility: "CONTACTS", profileVisibility: "EVERYONE", aboutVisibility: "CONTACTS", readReceipts: true });
  const [blockedUsers, setBlockedUsers] = useState<any[]>([]);
  const [error, setError] = useState("");
  const [socketState, setSocketState] = useState("غير متصل");
  const [typing, setTyping] = useState(false);
  const socketRef = useRef<Socket | null>(null);
  const socketReadyRef = useRef(false);
  const activeConversationIdRef = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const request = useCallback(async (path: string, init: RequestInit = {}, auth = token) => {
    const response = await fetch(`${API}/api${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...init.headers }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.message || "تعذر إكمال الطلب");
    return data;
  }, [token]);

  const loadConversations = useCallback(async () => {
    const rows = await request("/conversations");
    setConversations(rows);
  }, [request]);

  const loadHistory = useCallback(async (conversation: Conversation) => {
    const result = await request(`/conversations/${conversation.id}/messages`);
    setMessages(result.items || []);
  }, [request]);

  useEffect(() => {
    const saved = window.localStorage.getItem("wasl_session");
    if (saved) setToken(saved);
  }, []);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        const profile = await request("/me");
        if (cancelled) return;
        setMe(profile);
        await loadConversations();
        await loadSafety();
      } catch (e) {
        window.localStorage.removeItem("wasl_session");
        setToken("");
        setError(e instanceof Error ? e.message : "انتهت الجلسة");
      }
    })();
    return () => { cancelled = true; };
  }, [token, request, loadConversations]);

  useEffect(() => {
    if (!token) return;
    const socket = io(`${API}/messaging`, { auth: { token }, transports: ["websocket", "polling"] });
    socketRef.current = socket;
    socket.on("connect", () => setSocketState("متصل"));
    socket.on("messaging:ready", () => {
      socketReadyRef.current = true;
      if (activeConversationIdRef.current) {
        socket.emit("conversation:join", { conversationId: activeConversationIdRef.current });
        socket.emit("message:read", { conversationId: activeConversationIdRef.current });
      }
    });
    socket.on("disconnect", () => { socketReadyRef.current = false; setSocketState("غير متصل"); });
    socket.on("messaging:error", (payload) => setError(payload?.message || "مشكلة بالاتصال"));
    socket.on("message:new", (message: Message & { conversationId: string }) => {
      if (active?.id === message.conversationId) setMessages((current) => current.some(m => m.id === message.id) ? current : [...current, message]);
      loadConversations().catch(() => undefined);
    });
    socket.on("message:updated", (message: Message & { conversationId: string }) => {
      if (activeConversationIdRef.current === message.conversationId) {
        setMessages(current => current.map(item => item.id === message.id ? { ...item, ...message } : item));
      }
      loadConversations().catch(() => undefined);
    });
    socket.on("message:deleted", (payload: { id: string; deletedAt: string }) => {
      setMessages(current => current.map(item => item.id === payload.id ? { ...item, body: "This message was deleted.", deletedAt: payload.deletedAt, attachments: [], attachment: undefined } : item));
      loadConversations().catch(() => undefined);
    });
    socket.on("conversation:activity", () => { loadConversations().catch(() => undefined); });
    socket.on("typing:started", (payload) => { if (payload.conversationId === active?.id) setTyping(true); });
    socket.on("typing:stopped", (payload) => { if (payload.conversationId === active?.id) setTyping(false); });
    return () => { socketReadyRef.current = false; socket.disconnect(); socketRef.current = null; };
  }, [token, loadConversations]);

  useEffect(() => {
    activeConversationIdRef.current = active?.id ?? null;
    if (active?.id && socketReadyRef.current) {
      socketRef.current?.emit("conversation:join", { conversationId: active.id });
      socketRef.current?.emit("message:read", { conversationId: active.id });
    }
  }, [active?.id]);

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, [messages]);

  const activeTitle = useMemo(() => active?.peer?.profile?.displayName || active?.peer?.waslId || "المحادثة", [active]);

  async function authenticate(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const data = await request(mode === "register" ? "/auth/register" : "/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password, ...(mode === "register" ? { displayName } : {}), deviceName: "WASL Web", deviceType: "WEB" })
      }, "");
      window.localStorage.setItem("wasl_session", data.session.token);
      setToken(data.session.token);
    } catch (e) { setError(e instanceof Error ? e.message : "تعذر تسجيل الدخول"); }
    finally { setBusy(false); }
  }

  async function openConversation(conversation: Conversation) {
    setActive(conversation); setTyping(false);
    try {
      await loadHistory(conversation);
      if (socketReadyRef.current) {
        socketRef.current?.emit("conversation:join", { conversationId: conversation.id });
        socketRef.current?.emit("message:read", { conversationId: conversation.id });
      }
    } catch (e) { setError(e instanceof Error ? e.message : "تعذر تحميل المحادثة"); }
  }

  async function startDirect(event: FormEvent) {
    event.preventDefault(); setError("");
    try {
      await request("/conversations/direct", { method: "POST", body: JSON.stringify({ targetWaslId: targetId.trim().toUpperCase() }) });
      setTargetId("");
      const rows = await request("/conversations");
      setConversations(rows);
      const conversation = rows.find((row: Conversation) => row.peer?.waslId === targetId.trim().toUpperCase());
      if (conversation) await openConversation(conversation);
    } catch (e) { setError(e instanceof Error ? e.message : "تعذر بدء المحادثة"); }
  }

  async function sendMessage(event: FormEvent) {
    event.preventDefault();
    if (!active || !draft.trim()) return;
    const body = draft.trim(); setDraft("");
    try {
      const result = await request(`/conversations/${active.id}/messages`, { method: "POST", body: JSON.stringify({ body }) });
      setMessages(current => current.some(message => message.id === result.id) ? current : [...current, result]);
      await loadConversations();
    } catch (e) { setDraft(body); setError(e instanceof Error ? e.message : "فشل إرسال الرسالة"); }
  }


  async function editMessage(message: Message) {
    const body = window.prompt("تعديل الرسالة", message.body);
    if (body === null || !body.trim() || body.trim() === message.body) return;
    try {
      const updated = await request(`/conversations/${active?.id}/messages/${message.id}`, { method: "PATCH", body: JSON.stringify({ body: body.trim() }) });
      setMessages(current => current.map(item => item.id === updated.id ? { ...item, ...updated } : item));
    } catch (e) { setError(e instanceof Error ? e.message : "تعذر تعديل الرسالة"); }
  }

  async function deleteMessage(message: Message) {
    if (!active || !window.confirm("هل تريد حذف هذه الرسالة؟")) return;
    try {
      const result = await request(`/conversations/${active.id}/messages/${message.id}`, { method: "DELETE" });
      setMessages(current => current.map(item => item.id === message.id ? { ...item, ...result.message, attachments: [], attachment: undefined } : item));
      await loadConversations();
    } catch (e) { setError(e instanceof Error ? e.message : "تعذر حذف الرسالة"); }
  }

  async function uploadAttachment(file?: File) {
    if (!file || !active) return;
    setError(""); setBusy(true);
    try {
      const form = new FormData(); form.append("file", file);
      const response = await fetch(`${API}/api/conversations/${active.id}/attachments`, {
        method: "POST", headers: { Authorization: `Bearer ${token}` }, body: form
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "تعذر رفع الملف");
      setMessages(current => current.some(m => m.id === result.message.id) ? current : [...current, { ...result.message, attachment: result.attachment }]);
      await loadConversations();
    } catch (e) { setError(e instanceof Error ? e.message : "فشل رفع الملف"); }
    finally { setBusy(false); if (fileInputRef.current) fileInputRef.current.value = ""; }
  }

  async function downloadAttachment(attachment: Attachment) {
    if (!active) return;
    try {
      const response = await fetch(`${API}/api/conversations/${active.id}/attachments/${attachment.id}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) throw new Error("تعذر تنزيل المرفق");
      const blob = await response.blob(); const url = URL.createObjectURL(blob);
      const link = document.createElement("a"); link.href = url; link.download = attachment.originalName;
      document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
    } catch (e) { setError(e instanceof Error ? e.message : "فشل تنزيل الملف"); }
  }

  async function loadSafety() {
    try {
      const [settings, blocks] = await Promise.all([request("/safety/privacy"), request("/safety/blocks")]);
      setPrivacy(settings); setBlockedUsers(blocks);
    } catch (e) { setError(e instanceof Error ? e.message : "تعذر تحميل إعدادات الأمان"); }
  }

  async function savePrivacy(patch: Partial<PrivacySettings>) {
    try {
      const updated = await request("/safety/privacy", { method: "PATCH", body: JSON.stringify(patch) });
      setPrivacy(updated);
    } catch (e) { setError(e instanceof Error ? e.message : "تعذر حفظ الخصوصية"); }
  }

  async function blockActiveUser() {
    const waslId = active?.peer?.waslId;
    if (!waslId || !window.confirm("حظر هذا المستخدم؟ لن تتمكنوا من مراسلة بعضكما.")) return;
    try {
      await request("/safety/blocks", { method: "POST", body: JSON.stringify({ targetWaslId: waslId }) });
      setActive(null); setMessages([]); await loadSafety(); await loadConversations();
    } catch (e) { setError(e instanceof Error ? e.message : "تعذر حظر المستخدم"); }
  }

  async function reportActiveUser() {
    const waslId = active?.peer?.waslId;
    if (!waslId) return;
    const reason = window.prompt("سبب الإبلاغ: SPAM أو HARASSMENT أو IMPERSONATION أو INAPPROPRIATE_CONTENT أو OTHER", "SPAM");
    if (!reason) return;
    const normalized = reason.trim().toUpperCase();
    if (!["SPAM", "HARASSMENT", "IMPERSONATION", "INAPPROPRIATE_CONTENT", "OTHER"].includes(normalized)) { setError("سبب الإبلاغ غير صالح"); return; }
    try {
      await request("/safety/reports", { method: "POST", body: JSON.stringify({ targetWaslId: waslId, reason: normalized }) });
      setError("تم إرسال البلاغ للمراجعة");
    } catch (e) { setError(e instanceof Error ? e.message : "تعذر إرسال البلاغ"); }
  }

  async function logout() {
    socketRef.current?.disconnect();
    try { await request("/sessions/current", { method: "DELETE" }); } catch { /* local logout must still complete */ }
    window.localStorage.removeItem("wasl_session");
    setToken(""); setMe(null); setActive(null); setMessages([]); setConversations([]);
  }

  if (!token || !me) return (
    <main className="auth-shell">
      <section className="auth-card">
        <div className="brand-mark">W</div>
        <div className="brand-name">WASL<span>.</span></div>
        <p className="muted">مساحتك الخاصة للتواصل</p>
        <div className="auth-tabs">
          <button className={mode === "login" ? "selected" : ""} onClick={() => setMode("login")}>تسجيل الدخول</button>
          <button className={mode === "register" ? "selected" : ""} onClick={() => setMode("register")}>إنشاء حساب</button>
        </div>
        <form onSubmit={authenticate} className="auth-form">
          {mode === "register" && <label>الاسم الظاهر<input value={displayName} onChange={e => setDisplayName(e.target.value)} required placeholder="كيف سيظهر اسمك؟" /></label>}
          <label>البريد الإلكتروني<input type="email" value={email} onChange={e => setEmail(e.target.value)} required placeholder="name@example.com" /></label>
          <label>كلمة المرور<input type="password" value={password} onChange={e => setPassword(e.target.value)} required minLength={10} placeholder="10 أحرف على الأقل" /></label>
          {error && <p className="error">{error}</p>}
          <button className="primary wide" disabled={busy}>{busy ? "لحظة..." : mode === "login" ? "دخول إلى WASL" : "إنشاء حساب WASL"}</button>
        </form>
        <p className="tiny muted">حسابك وجلساتك تُدار عبر خادم WASL.</p>
      </section>
    </main>
  );

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-inline"><div className="brand-mini">W</div><strong>WASL<span>.</span></strong></div>
        <div className="top-actions"><span className="connection"><i className={socketState === "متصل" ? "online" : ""} />{socketState}</span><span className="user-label">{me.profile?.displayName || me.waslId}</span><button className="ghost" onClick={logout}>خروج</button></div>
      </header>
      <section className="workspace">
        <aside className="sidebar">
          <div className="side-heading"><div><span className="eyebrow">مساحتك</span><h1>المحادثات</h1></div><div className="avatar">{(me.profile?.displayName || "W").slice(0,1)}</div></div>
          <div className="id-card"><span>معرّف WASL الخاص بك</span><strong>{me.waslId}</strong><button onClick={() => navigator.clipboard?.writeText(me.waslId)}>نسخ المعرّف</button></div>
          <form className="new-chat" onSubmit={startDirect}><input value={targetId} onChange={e => setTargetId(e.target.value)} placeholder="أدخل WASL ID لبدء محادثة" /><button aria-label="بدء محادثة">+</button></form>
          <button className="ghost safety-toggle" onClick={() => setSafetyOpen(value => !value)}>{safetyOpen ? "إغلاق الخصوصية والأمان" : "الخصوصية والأمان"}</button>
          {safetyOpen && <div className="safety-panel">
            <strong>إعدادات الخصوصية</strong>
            <label>آخر ظهور<select value={privacy.lastSeenVisibility} onChange={e => savePrivacy({ lastSeenVisibility: e.target.value as PrivacySettings["lastSeenVisibility"] })}><option value="EVERYONE">الجميع</option><option value="CONTACTS">جهات الاتصال</option><option value="NOBODY">لا أحد</option></select></label>
            <label>الصورة والملف الشخصي<select value={privacy.profileVisibility} onChange={e => savePrivacy({ profileVisibility: e.target.value as PrivacySettings["profileVisibility"] })}><option value="EVERYONE">الجميع</option><option value="CONTACTS">جهات الاتصال</option><option value="NOBODY">لا أحد</option></select></label>
            <label>النبذة<select value={privacy.aboutVisibility} onChange={e => savePrivacy({ aboutVisibility: e.target.value as PrivacySettings["aboutVisibility"] })}><option value="EVERYONE">الجميع</option><option value="CONTACTS">جهات الاتصال</option><option value="NOBODY">لا أحد</option></select></label>
            <label className="privacy-check"><input type="checkbox" checked={privacy.readReceipts} onChange={e => savePrivacy({ readReceipts: e.target.checked })}/> مؤشرات القراءة</label>
            <strong>المستخدمون المحظورون</strong>
            {blockedUsers.map(item => <div className="blocked-item" key={item.blocked.waslId}><span>{item.blocked.profile?.displayName || item.blocked.waslId}</span><button onClick={async () => { await request("/safety/blocks/" + item.blocked.waslId, { method: "DELETE" }); await loadSafety(); }}>إلغاء الحظر</button></div>)}
            {!blockedUsers.length && <small>لا يوجد مستخدمون محظورون.</small>}
          </div>}
          <div className="conversation-list">
            {conversations.map(c => <button key={c.id} className={active?.id === c.id ? "conversation active" : "conversation"} onClick={() => openConversation(c)}>
              <div className="avatar">{(c.peer?.profile?.displayName || c.peer?.waslId || "?").slice(0,1)}</div>
              <div className="conversation-copy"><strong>{c.peer?.profile?.displayName || c.peer?.waslId || "محادثة"}</strong><span>{c.lastMessage?.body || "ابدأ المحادثة الآن"}</span></div>
              <small>{c.lastMessage ? new Date(c.lastMessage.createdAt).toLocaleTimeString("ar", { hour: "2-digit", minute: "2-digit" }) : ""}</small>
            </button>)}
            {!conversations.length && <div className="empty-list">لا توجد محادثات بعد.<br/>ابدأ محادثة باستخدام WASL ID.</div>}
          </div>
          <div className="sidebar-footer">WASL · تواصل بلا حدود</div>
        </aside>
        <section className="chat-panel">
          {active ? <>
            <div className="chat-header"><div className="avatar">{(activeTitle || "W").slice(0,1)}</div><div><strong>{activeTitle}</strong><span>{active.peer?.waslId || "محادثة خاصة"}</span></div><span className="secure-label">● اتصال WASL</span><div className="chat-safety"><button onClick={reportActiveUser}>إبلاغ</button><button onClick={blockActiveUser}>حظر</button></div></div>
            <div className="messages">
              <div className="date-chip">بداية المحادثة</div>
              {messages.map(m => <div key={m.id} className={m.senderId === me.id ? "message-row mine" : "message-row"}><div className="bubble">{m.body !== "[attachment]" && m.body}{!m.deletedAt && (m.attachments || (m.attachment ? [m.attachment] : [])).map(a => <button type="button" className="attachment-link" key={a.id} onClick={() => downloadAttachment(a)}>📎 {a.originalName} · {(a.size / 1024).toFixed(1)} KB</button>)}<time>{new Date(m.createdAt).toLocaleTimeString("ar", { hour: "2-digit", minute: "2-digit" })}{m.editedAt ? " · معدّلة" : ""}</time>{m.senderId === me.id && !m.deletedAt && <span className="message-actions"><button type="button" onClick={() => editMessage(m)}>تعديل</button><button type="button" onClick={() => deleteMessage(m)}>حذف</button></span>}</div></div>)}
              {typing && <div className="typing">يكتب الآن...</div>}
              <div ref={bottomRef} />
            </div>
            <form className="composer" onSubmit={sendMessage}><input value={draft} onChange={e => setDraft(e.target.value)} onFocus={() => socketRef.current?.emit("typing:start", { conversationId: active.id })} onBlur={() => socketRef.current?.emit("typing:stop", { conversationId: active.id })} placeholder="اكتب رسالتك هنا..." /><input ref={fileInputRef} className="file-input-hidden" type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={e => uploadAttachment(e.target.files?.[0])} /><button type="button" className="attach-button" disabled={busy} onClick={() => fileInputRef.current?.click()} aria-label="إرفاق ملف">📎</button><button className="send-button" disabled={!draft.trim()}>إرسال <span>➤</span></button></form>
          </> : <div className="welcome"><div className="welcome-orb">W</div><h2>أهلاً بك في WASL</h2><p>اختر محادثة من القائمة أو ابدأ محادثة جديدة باستخدام WASL ID.</p><span>مساحتك الخاصة، أينما كنت.</span></div>}
          {error && <button className="toast" onClick={() => setError("")}>{error} ×</button>}
        </section>
      </section>
    </main>
  );
}
