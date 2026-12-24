import { AppState } from "react-native";
import { Socket } from "socket.io-client";
import { callAudio, callNotice, prepareCallPermissions } from "./callDevice";
import { callHandled, pushActive } from "./push";
import { mediaDevices, MediaStream, RTCIceCandidate, RTCPeerConnection, RTCSessionDescription } from "./webrtc";

export type CallPeer = { name: string; username?: string | null; avatarUrl?: string | null };
export type CallPhase = "outgoing" | "incoming" | "connecting" | "active" | "ended";
export type CallState = {
  phase: CallPhase; outgoing: boolean; conversationId: string; peer: CallPeer; video: boolean;
  muted: boolean; speaker: boolean; camera: boolean; sharing: boolean; busyMedia: boolean;
  peerMuted: boolean; peerCamera: boolean; peerSharing: boolean;
  local: MediaStream | null; remote: MediaStream | null;
  connectedAt: number | null; reconnecting: boolean; message: string;
  /** The other phone really rings; it may be in another call meanwhile. */
  ringing: boolean; calleeBusy: boolean;
  held: boolean; peerHeld: boolean;
};
type Media = { audio: boolean; video: boolean; screen: boolean };
type Signal = { type: "description"; description: any } | { type: "candidate"; candidate: any } | ({ type: "media" } & Media) | { type: "restart" } | { type: "hold"; on: boolean };
type Incoming = { callId: string; conversationId: string; video: boolean; from: { waslId: string; displayName: string; username?: string | null; avatarUrl?: string | null } };

const START_ERRORS: Record<string, string> = {
  BUSY: "المستخدم مشغول بمكالمتين الآن.",
  NOT_ALLOWED: "هذا الشخص لا يستقبل مكالمات منك.",
  OFFLINE: "غير متصل الآن. ستظهر له مكالمة فائتة.",
  ALREADY_IN_CALL: "أنت في مكالمة على جهاز آخر.",
  NOT_FOUND: "لا يمكن الاتصال بهذا المستخدم.",
  RATE_LIMITED: "محاولات كثيرة. انتظر دقيقة.",
};
const END_REASONS: Record<string, string> = {
  ended: "انتهت المكالمة", declined: "تم رفض المكالمة", cancelled: "أُلغيت المكالمة", no_answer: "لم يتم الرد",
  answered_elsewhere: "تم الرد من جهاز آخر", connection_lost: "انقطع الاتصال",
};
const GIVE_UP_MS = 40_000;

type Host = { changed(): void; finished(line: Line): void; hasOther(line: Line): boolean; incoming(payload: Incoming): void };

/**
 * One call. Sound and one picture channel are negotiated when the call starts;
 * the camera, the screen or nothing is then placed on that channel without negotiating again.
 */
class Line {
  state: CallState | null = null;
  socket: Socket | null = null;
  callId: string | null = null;
  private iceServers: any[] = [];
  private pc: any = null;
  private audioTrack: any = null;
  private cameraTrack: any = null;
  private screenTrack: any = null;
  private videoSender: any = null;
  private resumeCamera = false;
  private candidates: any[] = [];
  // Signals are applied strictly in order, because each step is asynchronous.
  private queue: Promise<void> = Promise.resolve();
  private giveUp: ReturnType<typeof setTimeout> | null = null;
  private clearTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(private host: Host) {}
  get live() { return !!this.state && this.state.phase !== "ended"; }

  private set(patch: Partial<CallState>) {
    if (!this.state) return;
    this.state = { ...this.state, ...patch };
    this.host.changed();
  }

  handle(event: string, payload: any) {
    if (event === "messaging:ready") return void this.sync();
    if (!this.callId || payload.callId !== this.callId) return;
    if (event === "call:ringing") this.set({ ringing: true });
    else if (event === "call:accepted") this.accepted();
    else if (event === "call:signal") this.enqueue(() => this.onSignal(payload.data));
    else if (event === "call:ended") this.finish(END_REASONS[payload.reason] ?? END_REASONS.ended);
  }

  private async ask(event: string, payload: object): Promise<any> {
    try { return await this.socket?.timeout(12_000).emitWithAck(event, payload) ?? { ok: false }; } catch { return { ok: false }; }
  }
  private signal(data: Signal) { this.socket?.emit("call:signal", { callId: this.callId, data }); }
  private enqueue(step: () => Promise<void>) {
    const id = this.callId;
    this.queue = this.queue.then(async () => { if (id && id === this.callId) await step(); }).catch(error => console.warn("WASL call step failed", error));
  }

  private open(patch: Pick<CallState, "phase" | "outgoing" | "conversationId" | "peer" | "video">) {
    if (this.clearTimer) { clearTimeout(this.clearTimer); this.clearTimer = null; }
    this.state = {
      ...patch, muted: false, speaker: patch.video, camera: false, sharing: false, busyMedia: false, peerMuted: false, peerCamera: patch.video, peerSharing: false,
      local: null, remote: null, connectedAt: null, reconnecting: false, message: "", ringing: false, calleeBusy: false, held: false, peerHeld: false,
    };
    this.host.changed();
  }

  async start(conversationId: string, peer: CallPeer, video: boolean) {
    if (this.live) return;
    this.open({ phase: "outgoing", outgoing: true, conversationId, peer, video });
    const attempt = this.state;
    const still = () => !!this.state && this.state.phase !== "ended" && this.state.conversationId === conversationId;
    await prepareCallPermissions();
    if (!still()) return;
    if (!(await this.openMedia(video))) return;
    if (!still()) return this.releaseMedia();
    callAudio.begin(video, true);
    callAudio.speaker(video);
    const result = await this.ask("call:start", { conversationId, video });
    if (!result.ok) return still() || attempt === this.state ? this.finish(START_ERRORS[result.code] ?? "تعذّر الاتصال. تحقق من الإنترنت.") : undefined;
    if (!still()) { this.socket?.emit("call:end", { callId: result.callId }); return; }
    this.callId = result.callId; this.iceServers = result.iceServers;
    if (this.state?.phase === "outgoing") this.set({ ringing: result.ringing !== false, calleeBusy: !!result.waiting });
  }

  receive(payload: Incoming, second: boolean) {
    this.callId = payload.callId;
    this.open({ phase: "incoming", outgoing: false, conversationId: payload.conversationId, video: payload.video, peer: { name: payload.from.displayName, username: payload.from.username, avatarUrl: payload.from.avatarUrl } });
    if (second) callNotice.waiting(); else this.ring();
  }
  /** In the background the notification rings; the app takes over when it is opened. */
  ring() {
    if (!this.state || (AppState.currentState !== "active" && pushActive())) return;
    callHandled(this.callId);
    callNotice.ring(this.state.peer.name, this.state.video);
  }

  /** On hold nobody hears or sees the other, but the connection stays. */
  async hold(on: boolean) {
    if (!this.live || this.state!.held === on || this.state!.phase === "incoming") return;
    if (on) {
      if (this.screenTrack) await this.stopShare();
      this.resumeCamera = !!this.cameraTrack;
      if (this.cameraTrack) await this.toggleCamera();
    }
    this.set({ held: on });
    if (this.audioTrack) this.audioTrack.enabled = !on && !this.state?.muted;
    this.hearPeer();
    this.signal({ type: "hold", on });
    if (on) return;
    callNotice.ongoing(this.state?.peer.name ?? "WASL");
    callAudio.speaker(!!this.state?.speaker);
    if (this.resumeCamera && !this.cameraTrack) await this.toggleCamera();
    this.resumeCamera = false;
  }
  private hearPeer() { for (const receiver of this.pc?.getReceivers?.() ?? []) if (receiver.track?.kind === "audio") receiver.track.enabled = !this.state?.held; }

  async accept() {
    const id = this.callId;
    if (this.state?.phase !== "incoming" || !id) return;
    callHandled(id);
    callNotice.stopRinging();
    this.set({ phase: "connecting" });
    await prepareCallPermissions();
    if (this.callId !== id || !(await this.openMedia(this.state.video))) { if (this.callId === id) this.socket?.emit("call:end", { callId: id }); return; }
    if (this.callId !== id) return this.releaseMedia();
    callAudio.begin(this.state.video, false);
    callAudio.speaker(this.state.video);
    const result = await this.ask("call:accept", { callId: id });
    if (this.callId !== id) return;
    if (!result.ok) return this.finish("انتهت المكالمة قبل الرد.");
    this.iceServers = result.iceServers;
    this.enqueue(() => this.connect());
  }

  private accepted() {
    if (this.state?.phase !== "outgoing") return;
    callAudio.answered();
    this.set({ phase: "connecting" });
    this.enqueue(async () => {
      await this.connect();
      const audio = this.pc.addTransceiver(this.audioTrack ?? "audio", { direction: "sendrecv" });
      const picture = this.pc.addTransceiver("video", { direction: "sendrecv" });
      this.videoSender = picture.sender;
      if (this.audioTrack && !audio.sender.track) await audio.sender.replaceTrack(this.audioTrack);
      await this.placePicture();
      await this.offer(false);
    });
  }

  private async connect() {
    if (this.pc) return;
    const pc: any = new RTCPeerConnection({ iceServers: this.iceServers });
    this.pc = pc;
    pc.addEventListener("icecandidate", (event: any) => { if (event.candidate && this.pc === pc) this.signal({ type: "candidate", candidate: event.candidate.toJSON?.() ?? event.candidate }); });
    pc.addEventListener("track", (event: any) => {
      // Sound plays by itself. Android's view looks for a picture only once, when it receives a stream,
      // so the stream must already contain the picture.
      if (this.pc !== pc) return;
      if (event.track?.kind !== "video") return this.hearPeer();
      this.set({ remote: new MediaStream([event.track]) });
    });
    pc.addEventListener("connectionstatechange", () => { if (this.pc === pc) this.onConnection(pc.connectionState); });
    this.watch();
    callNotice.ongoing(this.state?.peer.name ?? "WASL");
  }

  private onConnection(status: string) {
    if (status === "connected") {
      if (this.giveUp) { clearTimeout(this.giveUp); this.giveUp = null; }
      this.set({ phase: "active", reconnecting: false, connectedAt: this.state?.connectedAt ?? Date.now() });
      this.sendMedia();
    } else if (status === "disconnected" || status === "failed") {
      this.set({ reconnecting: true });
      this.watch();
      if (status === "failed") this.recover();
    }
  }

  private watch() { if (!this.giveUp) this.giveUp = setTimeout(() => { this.giveUp = null; this.end("انقطع الاتصال"); }, GIVE_UP_MS); }

  /** A new network path. Only the caller offers, so both sides never offer at once. */
  private recover() {
    if (!this.pc) return;
    if (this.state?.outgoing) this.enqueue(() => this.offer(true)); else this.signal({ type: "restart" });
  }

  private async offer(iceRestart: boolean) {
    if (this.pc.signalingState !== "stable") {
      // The previous offer was lost while the connection to the server was down.
      if (this.pc.localDescription) this.signal({ type: "description", description: this.pc.localDescription.toJSON?.() ?? this.pc.localDescription });
      return;
    }
    const description = await this.pc.createOffer({ iceRestart });
    await this.pc.setLocalDescription(description);
    this.signal({ type: "description", description });
  }

  private async onSignal(data: Signal) {
    if (data.type === "media") return this.set({ peerMuted: !data.audio, peerCamera: data.video, peerSharing: data.screen });
    if (data.type === "hold") return this.set({ peerHeld: data.on });
    if (data.type === "restart") { if (this.state?.outgoing) this.recover(); return; }
    if (!this.pc) { if (this.state?.outgoing) return; await this.connect(); }
    if (data.type === "candidate") {
      if (this.pc.remoteDescription) await this.pc.addIceCandidate(new RTCIceCandidate(data.candidate)).catch(() => undefined);
      else this.candidates.push(data.candidate);
      return;
    }
    if (data.description.type === "answer" && this.pc.signalingState !== "have-local-offer") return;
    await this.pc.setRemoteDescription(new RTCSessionDescription(data.description));
    for (const candidate of this.candidates.splice(0)) await this.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => undefined);
    if (data.description.type !== "offer") return;
    if (!this.videoSender) {
      for (const transceiver of this.pc.getTransceivers()) {
        transceiver.direction = "sendrecv";
        if (transceiver.receiver.track?.kind === "video") this.videoSender = transceiver.sender;
        else if (this.audioTrack) await transceiver.sender.replaceTrack(this.audioTrack);
      }
      await this.placePicture();
    }
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    this.signal({ type: "description", description: answer });
  }

  private async openMedia(video: boolean) {
    try {
      const stream: any = await mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: "user", width: 1280, height: 720, frameRate: 30 } : false } as any);
      this.audioTrack = stream.getAudioTracks()[0] ?? null;
      this.cameraTrack = stream.getVideoTracks()[0] ?? null;
      if (!this.state || this.state.phase === "ended") { this.releaseMedia(); return false; }
      this.set({ camera: !!this.cameraTrack, local: this.cameraTrack ? new MediaStream([this.cameraTrack]) : null });
      return true;
    } catch {
      this.finish(video ? "اسمح لوصل باستخدام الكاميرا والميكروفون من إعدادات الهاتف." : "اسمح لوصل باستخدام الميكروفون من إعدادات الهاتف.");
      return false;
    }
  }

  private placePicture() { return Promise.resolve(this.videoSender?.replaceTrack(this.screenTrack ?? this.cameraTrack ?? null)); }
  private sendMedia() { if (this.state) this.signal({ type: "media", audio: !this.state.muted, video: this.state.camera || this.state.sharing, screen: this.state.sharing }); }

  toggleMute() {
    if (!this.state) return;
    const muted = !this.state.muted;
    if (this.audioTrack) this.audioTrack.enabled = !muted && !this.state.held;
    this.set({ muted }); this.sendMedia();
  }

  toggleSpeaker() {
    if (!this.state) return;
    const speaker = !this.state.speaker;
    callAudio.speaker(speaker); this.set({ speaker });
  }

  /** Runs one camera or screen change at a time; returns a message for the person when it fails. */
  private async change(action: () => Promise<void>, problem: string): Promise<string | null> {
    if (!this.state || this.state.busyMedia || this.state.phase === "ended") return null;
    const id = this.callId;
    this.set({ busyMedia: true });
    try { await action(); return null; } catch { return this.callId === id ? problem : null; }
    finally { if (this.callId === id) { this.set({ busyMedia: false }); this.sendMedia(); } else if (!this.callId) this.releaseMedia(); }
  }

  toggleCamera() {
    return this.change(async () => {
      if (this.cameraTrack) {
        const old = this.cameraTrack;
        this.cameraTrack = null;
        await this.placePicture();
        old.stop();
        this.set({ camera: false, local: null });
      } else {
        const stream: any = await mediaDevices.getUserMedia({ audio: false, video: { facingMode: "user", width: 1280, height: 720, frameRate: 30 } } as any);
        this.cameraTrack = stream.getVideoTracks()[0];
        await this.placePicture();
        this.set({ camera: true, local: new MediaStream([this.cameraTrack]) });
        if (!this.state?.speaker) this.toggleSpeaker();
      }
    }, "تعذّر تشغيل الكاميرا. تحقق من الإذن.");
  }

  flipCamera() { this.cameraTrack?._switchCamera?.(); }

  toggleShare() {
    return this.change(async () => {
      if (this.screenTrack) return this.stopShare();
      const stream: any = await (mediaDevices as any).getDisplayMedia({ video: true });
      const track = stream.getVideoTracks()[0];
      this.screenTrack = track;
      // Stopped from Android's own notification.
      track.addEventListener("ended", () => { if (this.screenTrack === track) void this.stopShare().then(() => this.sendMedia()); });
      await this.placePicture();
      this.set({ sharing: true });
    }, "لم تبدأ مشاركة الشاشة.");
  }

  private async stopShare() {
    const track = this.screenTrack;
    this.screenTrack = null;
    this.set({ sharing: false });
    await this.placePicture();
    track?.stop();
  }

  async sync() {
    const id = this.callId;
    const result = await this.ask("call:sync", id ? { callId: id } : {});
    if (!result.ok || this.callId !== id) return;
    if (result.incoming && result.incoming.callId !== id) this.host.incoming(result.incoming);
    if (id) {
      if (result.active) {
        if (result.answered && this.state?.phase === "outgoing") this.accepted();
        else if (this.pc && this.pc.connectionState !== "connected") this.recover();
        else if (this.pc) { this.sendMedia(); this.signal({ type: "hold", on: !!this.state?.held }); }
      } else if (result.incoming?.callId !== id) this.finish(END_REASONS.ended);
    }
  }

  hangUp() { this.end(this.state?.phase === "incoming" ? "تم رفض المكالمة" : "انتهت المكالمة"); }
  private end(message: string) {
    if (!this.state || this.state.phase === "ended") return;
    if (this.callId) this.socket?.emit("call:end", { callId: this.callId });
    this.finish(message);
  }

  private finish(message: string) {
    if (!this.state || this.state.phase === "ended") return;
    const last = !this.host.hasOther(this);
    if (this.state.phase === "incoming") callHandled(this.callId);
    if (this.state.phase === "incoming" || last) callNotice.stopRinging();
    if (last) { callAudio.end(); callNotice.finished(); }
    if (this.giveUp) { clearTimeout(this.giveUp); this.giveUp = null; }
    this.callId = null; this.candidates = []; this.videoSender = null;
    const pc = this.pc;
    this.pc = null;
    this.releaseMedia();
    try { pc?.close(); } catch { /* already closed */ }
    this.set({ phase: "ended", message, local: null, remote: null, reconnecting: false, sharing: false, camera: false });
    // With another call open there is nothing to show about this one.
    if (!last) { this.state = null; return this.host.finished(this); }
    this.clearTimer = setTimeout(() => { this.state = null; this.host.changed(); }, 2200);
  }

  private releaseMedia() {
    for (const track of [this.audioTrack, this.cameraTrack, this.screenTrack]) { try { track?.stop(); } catch { /* already stopped */ } }
    this.audioTrack = this.cameraTrack = this.screenTrack = null;
  }
}

/** The call on screen and, when there is one, a second call that rings or is on hold. */
export class CallEngine {
  private listeners = new Set<() => void>();
  private lines: [Line, Line];
  private current: Line;
  private view: { call: CallState | null; other: CallState | null } = { call: null, other: null };

  constructor() {
    const host: Host = {
      changed: () => this.changed(),
      hasOther: line => this.lines.some(item => item !== line && item.live),
      incoming: payload => this.receive(payload),
      finished: line => {
        const other = this.lines.find(item => item !== line)!;
        if (this.current === line) {
          this.current = other;
          // The waiting call becomes an ordinary one; a held call continues.
          if (other.state?.phase === "incoming") { callAudio.end(); callNotice.finished(); other.ring(); } else void other.hold(false);
        }
        this.changed();
      },
    };
    this.lines = [new Line(host), new Line(host)];
    this.current = this.lines[0];
  }

  /** Coming to the front while a call waits for an answer. */
  opened() { if (this.current.state?.phase === "incoming") this.current.ring(); }
  get callId() { return this.current.live ? this.current.callId : null; }

  subscribe = (listener: () => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };
  getState = () => this.view.call;
  getOther = () => this.view.other;
  get state() { return this.view.call; }
  private get other() { return this.lines.find(line => line !== this.current)!; }
  private changed() {
    this.view = { call: this.current.state, other: this.other.live ? this.other.state : null };
    this.listeners.forEach(listener => listener());
  }

  attach(socket: Socket) {
    for (const line of this.lines) line.socket = socket;
    const events = ["messaging:ready", "call:accepted", "call:ringing", "call:signal", "call:ended"];
    const handlers = events.map(event => [event, (payload: any) => this.lines.forEach(line => line.handle(event, payload))] as const);
    const incoming = (payload: Incoming) => this.receive(payload);
    for (const [event, handler] of handlers) socket.on(event, handler);
    socket.on("call:incoming", incoming);
    if (socket.connected) for (const line of this.lines) void line.sync();
    return () => {
      for (const [event, handler] of handlers) socket.off(event, handler);
      socket.off("call:incoming", incoming);
      for (const line of this.lines) if (line.socket === socket) line.socket = null;
    };
  }

  private receive(payload: Incoming) {
    if (this.lines.some(line => line.live && line.callId === payload.callId)) return;
    const second = this.current.live;
    const line = second ? this.other : this.current;
    if (!line.live) line.receive(payload, second);
  }

  async start(conversationId: string, peer: CallPeer, video: boolean) { if (!this.lines.some(line => line.live)) await this.current.start(conversationId, peer, video); }
  accept() { return this.current.accept(); }
  hangUp() { this.current.hangUp(); }
  dispose() { for (const line of this.lines) line.hangUp(); }

  /** Answers the second call and ends or holds the first. */
  async answerSecond(keep: boolean) {
    const [first, second] = [this.current, this.other];
    if (second.state?.phase !== "incoming") return;
    callNotice.stopRinging();
    // A call that is not connected yet cannot be put on hold.
    if (keep && first.state?.phase === "active") await first.hold(true);
    this.current = second;
    this.changed();
    if (first.live && !first.state?.held) first.hangUp();
    await second.accept();
  }
  declineSecond() { this.other.hangUp(); }
  async swap() {
    const [first, second] = [this.current, this.other];
    if (!second.live || second.state?.phase === "incoming") return;
    await first.hold(true);
    this.current = second;
    this.changed();
    await second.hold(false);
  }

  toggleMute() { this.current.toggleMute(); }
  toggleSpeaker() { this.current.toggleSpeaker(); }
  toggleCamera() { return this.current.toggleCamera(); }
  flipCamera() { this.current.flipCamera(); }
  toggleShare() { return this.current.toggleShare(); }
}
