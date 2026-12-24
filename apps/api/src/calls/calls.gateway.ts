import { Body, Controller, Get, NotFoundException, Param, Post, UseGuards } from "@nestjs/common";
import { ConnectedSocket, MessageBody, OnGatewayDisconnect, OnGatewayInit, SubscribeMessage, WebSocketGateway, WebSocketServer } from "@nestjs/websockets";
import { Server, Socket } from "socket.io";
import { CurrentSession, WaslSession } from "../auth/current-session.decorator";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { MessagingGateway } from "../messaging/messaging.gateway";
import { CallsService } from "./calls.service";

type CallSocket = Socket & { data: { waslSession?: { id: string; userId: string }; callWindow?: { startedAt: number; count: number } } };
type CallPayload = { callId?: unknown; conversationId?: unknown; video?: unknown; data?: unknown } | undefined;

const MAX_SIGNAL_BYTES = 64 * 1024;
const EVENTS_PER_MINUTE = 600;
const text = (value: unknown) => (typeof value === "string" && value.length <= 64 ? value.trim() : "");

/** Shares the authenticated /messaging connection: MessagingGateway sets the session and rejects strangers. */
@WebSocketGateway({ namespace: "/messaging" })
export class CallsGateway implements OnGatewayInit, OnGatewayDisconnect {
  @WebSocketServer() server!: Server;

  constructor(private readonly calls: CallsService, private readonly messaging: MessagingGateway) {}

  afterInit() {
    this.calls.connect((target, event, payload, except) => {
      const room = this.server.to("userId" in target ? `user:${target.userId}` : target.socketId);
      (except ? room.except(except) : room).emit(event, payload);
    });
  }

  handleDisconnect(client: CallSocket) {
    const session = client.data.waslSession;
    if (session) this.calls.disconnected(session.userId, client.id);
  }

  @SubscribeMessage("call:start")
  start(@ConnectedSocket() client: CallSocket, @MessageBody() payload: CallPayload) {
    const conversationId = text(payload?.conversationId);
    return this.guard(client, !!conversationId, (userId) =>
      this.calls.start(userId, client.id, conversationId, payload?.video === true, (id) => this.messaging.isOnline(id)));
  }

  @SubscribeMessage("call:accept")
  accept(@ConnectedSocket() client: CallSocket, @MessageBody() payload: CallPayload) {
    const callId = text(payload?.callId);
    return this.guard(client, !!callId, (userId) => this.calls.accept(userId, client.id, callId));
  }

  @SubscribeMessage("call:end")
  end(@ConnectedSocket() client: CallSocket, @MessageBody() payload: CallPayload) {
    const callId = text(payload?.callId);
    return this.guard(client, !!callId, (userId) => this.calls.end(userId, callId));
  }

  @SubscribeMessage("call:signal")
  signal(@ConnectedSocket() client: CallSocket, @MessageBody() payload: CallPayload) {
    const callId = text(payload?.callId);
    const data = payload?.data;
    const valid = !!callId && typeof data === "object" && data !== null && JSON.stringify(data).length <= MAX_SIGNAL_BYTES;
    return this.guard(client, valid, (userId) => this.calls.signal(userId, client.id, callId, data));
  }

  @SubscribeMessage("call:sync")
  sync(@ConnectedSocket() client: CallSocket, @MessageBody() payload: CallPayload) {
    return this.guard(client, true, (userId) => this.calls.sync(userId, client.id, text(payload?.callId) || undefined));
  }

  private async guard<T>(client: CallSocket, valid: boolean, run: (userId: string) => T | Promise<T>) {
    const session = client.data.waslSession;
    if (!session) return { ok: false, code: "UNAUTHORIZED" };
    if (!valid) return { ok: false, code: "INVALID_INPUT" };
    const now = Date.now();
    if (!client.data.callWindow || now - client.data.callWindow.startedAt > 60_000) client.data.callWindow = { startedAt: now, count: 0 };
    if (++client.data.callWindow.count > EVENTS_PER_MINUTE) return { ok: false, code: "RATE_LIMITED" };
    return run(session.userId);
  }
}

@Controller("calls")
@UseGuards(SessionAuthGuard)
export class CallsController {
  constructor(private readonly calls: CallsService) {}

  @Get()
  history(@CurrentSession() session: WaslSession) {
    return this.calls.history(session.userId);
  }
}

/** No session here: the one-time key inside the notification proves which phone is asking. */
@Controller("call-notice")
export class CallNoticeController {
  constructor(private readonly calls: CallsService) {}

  @Post(":id")
  async act(@Param("id") id: string, @Body() body: { key?: unknown; action?: unknown }) {
    const result = await this.calls.fromNotification(id, body?.key, body?.action);
    if (!result.ok) throw new NotFoundException("This call is over.");
    return result;
  }
}
