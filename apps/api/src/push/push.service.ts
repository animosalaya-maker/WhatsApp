import { Injectable, Logger } from "@nestjs/common";
import { createCipheriv, randomBytes } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";
import { IdentityService } from "./identity.service";

type Payload = Record<string, string | number | boolean | null>;

/** Reaches phones on which the app is closed. */
@Injectable()
export class PushService {
  private readonly logger = new Logger(PushService.name);

  constructor(private readonly prisma: PrismaService, private readonly identity: IdentityService) {}

  /** Remembers where this device receives notifications, and gives it the key that opens them. */
  async register(sessionId: string, token: string) {
    // A phone that changed its account must stop receiving for the previous one.
    await this.prisma.session.updateMany({ where: { pushToken: token, id: { not: sessionId } }, data: { pushToken: null, pushKey: null } });
    const pushKey = randomBytes(32).toString("base64");
    await this.prisma.session.update({ where: { id: sessionId }, data: { pushToken: token, pushKey } });
    return { key: pushKey };
  }

  async canReach(userId: string) { return this.identity.enabled && (await this.devices(userId)).length > 0; }

  /** Never throws: a failed notification must not fail a message or a call. */
  async send(userId: string, payload: Payload, seconds: number) {
    if (!this.identity.enabled) return;
    try {
      const devices = await this.devices(userId);
      if (!devices.length) return;
      const access = await this.identity.accessToken();
      await Promise.all(devices.map((device) => this.deliver(device, payload, seconds, access)));
    } catch (error) { this.logger.warn(`Notification failed: ${error instanceof Error ? error.message : error}`); }
  }

  async message(conversationId: string, message: { id: string; senderId: string; body: string; createdAt: Date }) {
    if (!this.identity.enabled) return;
    try {
      const people = await this.prisma.conversationParticipant.findMany({
        where: { conversationId },
        select: { userId: true, archived: true, mutedUntil: true, user: { select: { waslId: true, profile: { select: { displayName: true, username: true } }, privacy: { select: { profileVisibility: true } } } } },
      });
      const sender = people.find((item) => item.userId === message.senderId)?.user;
      if (!sender) return;
      const name = (sender.privacy?.profileVisibility === "NOBODY" ? null : sender.profile?.displayName) ?? (sender.profile?.username ? `@${sender.profile.username}` : sender.waslId);
      let text = message.body.slice(0, 300);
      if (message.body === "[attachment]") {
        const type = (await this.prisma.messageAttachment.findFirst({ where: { messageId: message.id }, select: { mimeType: true } }))?.mimeType ?? "";
        text = type.startsWith("audio/") ? "🎤 رسالة صوتية" : type.startsWith("image/") ? "📷 صورة" : "📄 ملف";
      }
      for (const item of people) {
        if (item.userId === message.senderId || item.archived || (item.mutedUntil && item.mutedUntil > new Date())) continue;
        void this.send(item.userId, { type: "message", conversationId, name, text, at: message.createdAt.getTime() }, 7 * 86_400);
      }
    } catch (error) { this.logger.warn(`Notification failed: ${error instanceof Error ? error.message : error}`); }
  }

  private devices(userId: string) {
    return this.prisma.session.findMany({ where: { userId, status: "ACTIVE", expiresAt: { gt: new Date() }, pushToken: { not: null }, pushKey: { not: null } }, select: { id: true, pushToken: true, pushKey: true } });
  }

  private async deliver(device: { id: string; pushToken: string | null; pushKey: string | null }, payload: Payload, seconds: number, access: string) {
    const response = await fetch(`https://fcm.googleapis.com/v1/projects/${this.identity.project}/messages:send`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${access}` }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ message: { token: device.pushToken, data: { e: seal(payload, device.pushKey!) }, android: { priority: "HIGH", ttl: `${seconds}s` } } }),
    });
    if (response.ok) return;
    const body: any = await response.json().catch(() => ({}));
    const code = body.error?.details?.find((item: any) => item.errorCode)?.errorCode;
    // The app was removed or the address is not real.
    if (code === "UNREGISTERED" || (response.status === 400 && /token/i.test(body.error?.message ?? ""))) await this.prisma.session.updateMany({ where: { id: device.id, pushToken: device.pushToken }, data: { pushToken: null, pushKey: null } });
    else this.logger.warn(`Notification was refused: ${response.status} ${body.error?.message ?? ""}`.slice(0, 300));
  }
}

/** Google only carries the notification; names and texts are readable on the phone alone. */
export function seal(payload: object, key: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "base64"), iv);
  const text = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return Buffer.concat([iv, text, cipher.getAuthTag()]).toString("base64");
}
