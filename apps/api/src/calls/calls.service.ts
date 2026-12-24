import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { PushService } from "../push/push.service";

export type CallOutcome = "ANSWERED" | "MISSED" | "DECLINED" | "CANCELLED";
type EndReason = "ended" | "declined" | "cancelled" | "no_answer" | "answered_elsewhere" | "connection_lost";
type Emit = (target: { userId: string } | { socketId: string }, event: string, payload: unknown, exceptSocketId?: string) => void;
type LiveCall = {
  id: string;
  conversationId: string;
  video: boolean;
  callerId: string;
  calleeId: string;
  callerSocket: string;
  calleeSocket: string | null;
  from: { waslId: string; displayName: string; username: string | null; avatarUrl: string | null };
  /** Lets the called phone answer from its notification, for this call only. */
  key: string;
  ringTimer?: NodeJS.Timeout;
  graceTimers: Map<string, NodeJS.Timeout>;
};

/** One conversation and one more that rings or is on hold. */
const MAX_CALLS = 2;
const failure = (code: string) => ({ ok: false as const, code });

/**
 * One-to-one calls. The server only introduces the two devices and keeps the history;
 * sound and picture travel between them, encrypted by WebRTC.
 * Live calls are kept in memory, which is correct for a single API instance.
 */
@Injectable()
export class CallsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(CallsService.name);
  // Nobody can be in more than MAX_CALLS of them.
  private readonly calls = new Map<string, LiveCall>();
  private emit: Emit = () => undefined;
  ringMs = 45_000;
  graceMs = 20_000;

  constructor(private readonly prisma: PrismaService, private readonly push: PushService) {}

  connect(emit: Emit) { this.emit = emit; }

  /** Calls that were live when the previous process stopped can never be finished by it. */
  async onApplicationBootstrap() {
    try {
      await this.prisma.call.updateMany({ where: { endedAt: null }, data: { endedAt: new Date() } });
    } catch (error) {
      this.logger.warn(`Could not close stale calls: ${error instanceof Error ? error.message : error}`);
    }
  }

  onApplicationShutdown() {
    for (const call of this.calls.values()) this.clearTimers(call);
  }

  async start(userId: string, socketId: string, conversationId: string, video: boolean, isOnline: (userId: string) => Promise<boolean>) {
    const participants = await this.prisma.conversationParticipant.findMany({
      where: { conversationId, conversation: { type: "DIRECT" } },
      select: { userId: true, user: { select: { waslId: true, profile: { select: { displayName: true, username: true, avatarUrl: true } }, privacy: { select: { profileVisibility: true, callVisibility: true } } } } },
    });
    const caller = participants.find((item) => item.userId === userId);
    const callee = participants.find((item) => item.userId !== userId);
    if (!caller || !callee) return failure("NOT_FOUND");
    const blocked = await this.prisma.userBlock.findFirst({
      where: { OR: [{ blockerId: userId, blockedId: callee.userId }, { blockerId: callee.userId, blockedId: userId }] },
      select: { id: true },
    });
    if (blocked) return failure("NOT_FOUND");
    const who = callee.user.privacy?.callVisibility ?? "EVERYONE";
    // "Contacts" are the people this person has written to: anyone can open a chat with a username.
    const allowed = who === "EVERYONE" || (who === "CONTACTS" && !!(await this.prisma.message.findFirst({ where: { conversationId, senderId: callee.userId }, select: { id: true } })));
    if (!allowed) return failure("NOT_ALLOWED");
    if (this.of(userId).length) return failure("ALREADY_IN_CALL");

    const online = await isOnline(callee.userId);
    const reachable = online || await this.push.canReach(callee.userId);
    const row = await this.prisma.call.create({
      data: { conversationId, callerId: userId, calleeId: callee.userId, video, outcome: "MISSED" },
      select: { id: true },
    });
    // Checked again after waiting for the database, because another call may have started meanwhile.
    const unavailable = this.of(userId).length ? "ALREADY_IN_CALL" : this.of(callee.userId).length >= MAX_CALLS ? "BUSY" : !reachable ? "OFFLINE" : null;
    if (unavailable) {
      await this.close(row.id, "MISSED");
      if (unavailable !== "ALREADY_IN_CALL") this.emit({ userId: callee.userId }, "call:history", {});
      return failure(unavailable);
    }

    const profile = caller.user.profile;
    const hidden = caller.user.privacy?.profileVisibility === "NOBODY";
    const call: LiveCall = {
      id: row.id, conversationId, video, callerId: userId, calleeId: callee.userId, callerSocket: socketId, calleeSocket: null, graceTimers: new Map(), key: randomBytes(24).toString("hex"),
      from: {
        waslId: caller.user.waslId,
        username: profile?.username ?? null,
        displayName: (hidden ? null : profile?.displayName) ?? (profile?.username ? `@${profile.username}` : caller.user.waslId),
        avatarUrl: hidden ? null : (profile?.avatarUrl ?? null),
      },
    };
    const waiting = this.of(callee.userId).length > 0;
    this.calls.set(call.id, call);
    call.ringTimer = setTimeout(() => { void this.finish(call, "MISSED", "no_answer"); }, this.ringMs);
    this.emit({ userId: callee.userId }, "call:incoming", this.invitation(call));
    // Also when connected: a phone in a pocket keeps its connection for a while but does not wake up by it.
    void this.push.send(callee.userId, { type: "call", callId: call.id, key: call.key, name: call.from.displayName, video }, Math.round(this.ringMs / 1000));
    return { ok: true as const, callId: call.id, waiting, ringing: online, iceServers: this.iceServers(userId) };
  }

  /** From the notification of a phone on which the app is closed. */
  async fromNotification(callId: string, key: unknown, action: unknown) {
    const call = this.calls.get(callId);
    const given = Buffer.from(typeof key === "string" ? key : "");
    if (!call || call.calleeSocket || given.length !== call.key.length || !timingSafeEqual(given, Buffer.from(call.key))) return failure("NOT_FOUND");
    if (action === "decline") await this.finish(call, "DECLINED", "declined");
    else this.emit({ socketId: call.callerSocket }, "call:ringing", { callId });
    return { ok: true as const };
  }

  async accept(userId: string, socketId: string, callId: string) {
    const call = this.calls.get(callId);
    if (!call || call.calleeId !== userId || call.calleeSocket) return failure("NOT_FOUND");
    call.calleeSocket = socketId;
    if (call.ringTimer) clearTimeout(call.ringTimer);
    await this.prisma.call.update({ where: { id: callId }, data: { outcome: "ANSWERED", answeredAt: new Date() } });
    if (!this.calls.has(callId)) return failure("NOT_FOUND");
    this.emit({ userId }, "call:ended", { callId, reason: "answered_elsewhere" satisfies EndReason }, socketId);
    void this.push.send(userId, { type: "call_end", callId, missed: false }, 60);
    this.emit({ socketId: call.callerSocket }, "call:accepted", { callId });
    return { ok: true as const, iceServers: this.iceServers(userId) };
  }

  async end(userId: string, callId: string) {
    const call = this.calls.get(callId);
    if (!call || !this.isParty(call, userId)) return failure("NOT_FOUND");
    if (call.calleeSocket) await this.finish(call, "ANSWERED", "ended");
    else if (userId === call.callerId) await this.finish(call, "CANCELLED", "cancelled");
    else await this.finish(call, "DECLINED", "declined");
    return { ok: true as const };
  }

  /** Relays connection details between the two devices of an answered call, and to nobody else. */
  signal(userId: string, socketId: string, callId: string, data: unknown) {
    const call = this.calls.get(callId);
    if (!call?.calleeSocket || !this.isParty(call, userId)) return failure("NOT_FOUND");
    const mine = userId === call.callerId ? call.callerSocket : call.calleeSocket;
    if (mine !== socketId) return failure("NOT_FOUND");
    this.emit({ socketId: userId === call.callerId ? call.calleeSocket : call.callerSocket }, "call:signal", { callId, data });
    return { ok: true as const };
  }

  /** After (re)connecting, a device learns whether it is being called and can take its call back. */
  sync(userId: string, socketId: string, currentCallId?: string) {
    const ringing = this.of(userId).find((call) => call.calleeId === userId && !call.calleeSocket);
    const incoming = ringing ? { incoming: this.invitation(ringing) } : {};
    const call = this.of(userId).find((item) => item.id === currentCallId);
    if (!call || (userId === call.calleeId && !call.calleeSocket)) return { ok: true as const, active: false, ...incoming };
    if (userId === call.callerId) call.callerSocket = socketId; else call.calleeSocket = socketId;
    const timer = call.graceTimers.get(userId);
    if (timer) { clearTimeout(timer); call.graceTimers.delete(userId); }
    return { ok: true as const, active: true, answered: !!call.calleeSocket, ...incoming };
  }

  disconnected(userId: string, socketId: string) {
    for (const call of this.of(userId)) {
      const mine = userId === call.callerId ? call.callerSocket : call.calleeSocket;
      if (mine !== socketId || call.graceTimers.has(userId)) continue;
      // A short network change must not end the call: sound flows directly between the devices.
      call.graceTimers.set(userId, setTimeout(() => {
        void this.finish(call, call.calleeSocket ? "ANSWERED" : "CANCELLED", "connection_lost");
      }, this.graceMs));
    }
  }

  async history(userId: string) {
    const person = { select: { waslId: true, profile: { select: { displayName: true, username: true, avatarUrl: true } }, privacy: { select: { profileVisibility: true } } } };
    const rows = await this.prisma.call.findMany({
      where: { OR: [{ callerId: userId }, { calleeId: userId }], endedAt: { not: null } },
      orderBy: { createdAt: "desc" },
      take: 60,
      include: { caller: person, callee: person },
    });
    return rows.map((row) => {
      const outgoing = row.callerId === userId;
      const { waslId, profile, privacy } = outgoing ? row.callee : row.caller;
      return {
        id: row.id, conversationId: row.conversationId, video: row.video, outgoing, outcome: row.outcome as CallOutcome, createdAt: row.createdAt,
        durationMs: row.answeredAt && row.endedAt ? row.endedAt.getTime() - row.answeredAt.getTime() : null,
        peer: { waslId, username: profile?.username ?? null, profile: privacy?.profileVisibility === "NOBODY" ? null : profile },
      };
    });
  }

  /** Short-lived TURN credentials, so the relay cannot be used by strangers. */
  iceServers(userId: string) {
    const host = process.env.TURN_HOST?.trim();
    const secret = process.env.TURN_SECRET;
    if (!host || !secret) return [{ urls: ["stun:stun.l.google.com:19302"] }];
    const username = `${Math.floor(Date.now() / 1000) + 12 * 3600}:${userId}`;
    const credential = createHmac("sha1", secret).update(username).digest("base64");
    return [{ urls: [`stun:${host}:3478`] }, { urls: [`turn:${host}:3478?transport=udp`, `turn:${host}:3478?transport=tcp`], username, credential }];
  }

  private invitation(call: LiveCall) {
    return { callId: call.id, conversationId: call.conversationId, video: call.video, from: call.from };
  }

  private of(userId: string) { return [...this.calls.values()].filter((call) => this.isParty(call, userId)); }

  private isParty(call: LiveCall, userId: string) { return userId === call.callerId || userId === call.calleeId; }

  private clearTimers(call: LiveCall) {
    if (call.ringTimer) clearTimeout(call.ringTimer);
    for (const timer of call.graceTimers.values()) clearTimeout(timer);
  }

  private async finish(call: LiveCall, outcome: CallOutcome, reason: EndReason) {
    if (!this.calls.delete(call.id)) return;
    this.clearTimers(call);
    if (!call.calleeSocket) void this.push.send(call.calleeId, { type: "call_end", callId: call.id, missed: outcome !== "DECLINED", name: call.from.displayName, video: call.video }, 86_400);
    for (const userId of [call.callerId, call.calleeId]) this.emit({ userId }, "call:ended", { callId: call.id, reason });
    await this.close(call.id, outcome);
    for (const userId of [call.callerId, call.calleeId]) this.emit({ userId }, "call:history", {});
  }

  private async close(id: string, outcome: CallOutcome) {
    await this.prisma.call.update({ where: { id }, data: { outcome, endedAt: new Date() } })
      .catch((error: unknown) => this.logger.error(`Could not save call ${id}: ${error instanceof Error ? error.message : error}`));
  }
}
