import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import { Logger, Optional } from "@nestjs/common";
import { createHash } from "node:crypto";
import { Server, Socket } from "socket.io";
import { PrismaService } from "../prisma/prisma.service";
import { PushService } from "../push/push.service";

type SocketSession = { id: string; userId: string };
type RateWindow = { startedAt: number; count: number };
type AuthenticatedSocket = Socket & { data: { waslSession?: SocketSession; sendWindow?: RateWindow } };

/** When a new message of this chat has to disappear. */
export const expiryOf = (rules?: { disappearSeconds?: number | null } | null) =>
  rules?.disappearSeconds ? { expiresAt: new Date(Date.now() + rules.disappearSeconds * 1000) } : {};

// HTTP throttling does not cover WebSocket events, so sends are limited here.
const SEND_WINDOW_MS = 60_000;
const SEND_LIMIT = 60;

@WebSocketGateway({
  namespace: "/messaging",
  cors: {
    origin: (process.env.CORS_ORIGINS || "").split(",").map(value => value.trim()).filter(Boolean),
    credentials: true,
  },
})
export class MessagingGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server!: Server;
  private readonly logger = new Logger(MessagingGateway.name);

  constructor(private readonly prisma: PrismaService, @Optional() private readonly push?: PushService) {}

  afterInit() {
    this.logger.log("WASL messaging gateway initialized");
  }

  async handleConnection(client: AuthenticatedSocket) {
    try {
      const token = this.readToken(client);
      if (!token) throw new Error("Missing session token");
      const refreshHash = createHash("sha256").update(token).digest("hex");
      const session = await this.prisma.session.findFirst({
        where: { refreshHash, status: "ACTIVE", expiresAt: { gt: new Date() } },
        select: { id: true, userId: true },
      });
      if (!session) throw new Error("Invalid or expired session");
      client.data.waslSession = session;
      await client.join([this.userRoom(session.userId), this.sessionRoom(session.id)]);
      await this.prisma.session.update({
        where: { id: session.id },
        data: { lastSeenAt: new Date() },
      });
      client.emit("messaging:ready", { userId: session.userId });
    } catch {
      client.emit("messaging:error", { code: "UNAUTHORIZED", message: "A valid WASL session is required." });
      client.disconnect(true);
    }
  }

  handleDisconnect() {}

  @SubscribeMessage("conversation:join")
  async joinConversation(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: { conversationId?: string },
  ) {
    const session = await this.getActiveSession(client);
    if (!session) return { ok: false, code: "UNAUTHORIZED" };
    const conversationId = payload?.conversationId?.trim();
    if (!conversationId) return { ok: false, code: "INVALID_INPUT" };
    const member = await this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId: session.userId } },
      select: { id: true },
    });
    if (!member) return { ok: false, code: "NOT_FOUND" };
    if (await this.isBlocked(conversationId, session.userId)) return { ok: false, code: "NOT_FOUND" };
    const targetRoom = this.conversationRoom(conversationId);
    for (const room of client.rooms) {
      if (room.startsWith("conversation:") && room !== targetRoom) {
        await client.leave(room);
      }
    }
    await client.join(targetRoom);
    return { ok: true, conversationId };
  }

  @SubscribeMessage("conversation:leave")
  async leaveConversation(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: { conversationId?: string },
  ) {
    const session = await this.getActiveSession(client);
    if (!session) return { ok: false, code: "UNAUTHORIZED" };
    const conversationId = payload?.conversationId?.trim();
    if (!conversationId) return { ok: false, code: "INVALID_INPUT" };
    const room = this.conversationRoom(conversationId);
    if (client.rooms.has(room)) await client.leave(room);
    return { ok: true, conversationId };
  }

  @SubscribeMessage("message:send")
  async sendMessage(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: { conversationId?: string; body?: string },
  ) {
    const session = await this.getActiveSession(client);
    if (!session) return { ok: false, code: "UNAUTHORIZED" };
    const conversationId = payload?.conversationId?.trim();
    const body = payload?.body?.trim();
    if (!conversationId || !body || body.length > 10000) return { ok: false, code: "INVALID_INPUT" };
    if (!this.allowSend(client)) return { ok: false, code: "RATE_LIMITED" };
    const member = await this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId: session.userId } },
      select: { id: true, conversation: { select: { disappearSeconds: true } } },
    });
    if (!member) return { ok: false, code: "NOT_FOUND" };
    if (await this.isBlocked(conversationId, session.userId)) return { ok: false, code: "NOT_FOUND" };

    const message = await this.prisma.message.create({
      data: { conversationId, senderId: session.userId, body, ...expiryOf(member.conversation) },
      select: { id: true, conversationId: true, senderId: true, body: true, createdAt: true },
    });
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });
    this.broadcastMessage(conversationId, message);
    return { ok: true, message };
  }

  @SubscribeMessage("typing:start")
  async typingStart(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: { conversationId?: string },
  ) {
    return this.broadcastTyping(client, payload?.conversationId, true);
  }

  @SubscribeMessage("typing:stop")
  async typingStop(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: { conversationId?: string },
  ) {
    return this.broadcastTyping(client, payload?.conversationId, false);
  }

  @SubscribeMessage("message:read")
  async markRead(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() payload: { conversationId?: string },
  ) {
    const session = await this.getActiveSession(client);
    const conversationId = payload?.conversationId?.trim();
    if (!session) return { ok: false, code: "UNAUTHORIZED" };
    if (!conversationId) return { ok: false, code: "INVALID_INPUT" };
    const participant = await this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId: session.userId } },
      select: { id: true },
    });
    if (!participant) return { ok: false, code: "NOT_FOUND" };
    if (await this.isBlocked(conversationId, session.userId)) return { ok: false, code: "NOT_FOUND" };
    const readAt = new Date();
    await this.prisma.conversationParticipant.update({
      where: { conversationId_userId: { conversationId, userId: session.userId } },
      data: { lastReadAt: readAt },
    });
    const privacy = await this.prisma.userPrivacySettings.findUnique({
      where: { userId: session.userId },
      select: { readReceipts: true },
    });
    const receipt = { conversationId, userId: session.userId, readAt };
    if (privacy?.readReceipts !== false) {
      this.server.to(this.conversationRoom(conversationId)).emit("message:read_receipt", receipt);
    }
    return { ok: true, ...receipt, receiptShared: privacy?.readReceipts !== false };
  }

  private async broadcastTyping(client: AuthenticatedSocket, rawId: string | undefined, active: boolean) {
    const session = await this.getActiveSession(client);
    const conversationId = rawId?.trim();
    if (!session) return { ok: false, code: "UNAUTHORIZED" };
    if (!conversationId) return { ok: false, code: "INVALID_INPUT" };
    const member = await this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId: session.userId } },
      select: { id: true },
    });
    if (!member) return { ok: false, code: "NOT_FOUND" };
    if (await this.isBlocked(conversationId, session.userId)) return { ok: false, code: "NOT_FOUND" };
    // The chat list also shows who is typing.
    const others = typeof this.prisma.conversationParticipant.findMany === "function"
      ? await this.prisma.conversationParticipant.findMany({ where: { conversationId, userId: { not: session.userId } }, select: { userId: true } }) : [];
    const rooms = [this.conversationRoom(conversationId), ...others.map((item) => this.userRoom(item.userId))];
    this.server.to(rooms).except(client.id).emit(
      active ? "typing:started" : "typing:stopped",
      { conversationId, userId: session.userId },
    );
    return { ok: true };
  }

  private async getActiveSession(client: AuthenticatedSocket): Promise<SocketSession | null> {
    const session = client.data.waslSession;
    if (!session) return null;
    const active = await this.prisma.session.findFirst({
      where: { id: session.id, userId: session.userId, status: "ACTIVE", expiresAt: { gt: new Date() } },
      select: { id: true, userId: true },
    });
    if (!active) client.disconnect(true);
    return active;
  }

  private readToken(client: Socket): string | undefined {
    const authToken = client.handshake.auth?.token;
    if (typeof authToken === "string" && authToken.trim()) return authToken.trim();
    const header = client.handshake.headers.authorization;
    if (typeof header === "string") {
      const [scheme, token] = header.split(" ");
      if (scheme === "Bearer" && token) return token;
    }
    return undefined;
  }

  broadcastMessage(conversationId: string, message: { id: string; conversationId: string; senderId: string; body: string; createdAt: Date }) {
    this.server.to(this.conversationRoom(conversationId)).emit("message:new", message);
    void this.push?.message(conversationId, message);
    this.notifyActivity(conversationId);
  }

  broadcastMessageUpdated(conversationId: string, message: { id: string; conversationId: string; senderId: string; body: string; createdAt: Date; editedAt: Date | null }) {
    this.server.to(this.conversationRoom(conversationId)).emit("message:updated", message);
    this.notifyActivity(conversationId);
  }

  broadcastMessageDeleted(conversationId: string, payload: { id: string; deletedAt: Date }) {
    this.server.to(this.conversationRoom(conversationId)).emit("message:deleted", payload);
    this.notifyActivity(conversationId);
  }

  async isOnline(userId: string): Promise<boolean> {
    return (await this.server.in(this.userRoom(userId)).fetchSockets()).length > 0;
  }

  /** Ends live connections of a revoked session; otherwise it would keep receiving messages. */
  disconnectSession(sessionId: string) {
    this.server?.in(this.sessionRoom(sessionId)).disconnectSockets(true);
  }

  /** Tells every participant's devices to refresh the chat list, even when the chat is not open. */
  notifyActivity(conversationId: string) {
    void this.prisma.conversationParticipant
      .findMany({ where: { conversationId }, select: { userId: true } })
      .then((participants) => {
        const rooms = participants.map((participant) => this.userRoom(participant.userId));
        if (rooms.length) this.server.to(rooms).emit("conversation:activity", { conversationId });
      })
      .catch((error) => this.logger.warn(`Activity notification failed: ${error instanceof Error ? error.message : error}`));
  }

  private allowSend(client: AuthenticatedSocket): boolean {
    const now = Date.now();
    const current = client.data.sendWindow;
    if (!current || now - current.startedAt >= SEND_WINDOW_MS) {
      client.data.sendWindow = { startedAt: now, count: 1 };
      return true;
    }
    current.count += 1;
    return current.count <= SEND_LIMIT;
  }

  private async isBlocked(conversationId: string, userId: string): Promise<boolean> {
    if (typeof this.prisma.conversationParticipant.findMany !== "function" || typeof this.prisma.userBlock?.findFirst !== "function") return false;
    const participants = await this.prisma.conversationParticipant.findMany({ where: { conversationId }, select: { userId: true } });
    const otherIds = participants.map(item => item.userId).filter(id => id !== userId);
    if (!otherIds.length) return false;
    const block = await this.prisma.userBlock.findFirst({
      where: { OR: [
        { blockerId: userId, blockedId: { in: otherIds } },
        { blockerId: { in: otherIds }, blockedId: userId },
      ] },
      select: { id: true },
    });
    return Boolean(block);
  }

  private sessionRoom(id: string) { return `session:${id}`; }
  private userRoom(userId: string) { return `user:${userId}`; }
  private conversationRoom(id: string) { return `conversation:${id}`; }
}
