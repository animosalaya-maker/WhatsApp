import { BadRequestException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";
import { unlink } from "node:fs/promises";
import { join } from "node:path";
import { PrismaService } from "../prisma/prisma.service";
import { MessagingGateway } from "./messaging.gateway";

const PAGE = 60;
const LINK = "http";
const ATTACHMENT = { id: true, originalName: true, mimeType: true, size: true, durationMs: true } as const;
const MESSAGE = { id: true, conversationId: true, senderId: true, body: true, createdAt: true, editedAt: true, attachments: { select: ATTACHMENT } } as const;
const KINDS = ["media", "docs", "links"] as const;
type Kind = (typeof KINDS)[number];

/** What a chat contains: its pictures, documents and links, saved messages and search. Also removes disappearing messages. */
@Injectable()
export class LibraryService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(LibraryService.name);
  private timer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService, private readonly gateway: MessagingGateway) {}

  onApplicationBootstrap() { this.timer = setInterval(() => { void this.removeExpired(); }, 60_000); }
  onApplicationShutdown() { if (this.timer) clearInterval(this.timer); }

  async details(userId: string, conversationId: string) {
    const [mine, conversation, base] = await Promise.all([
      this.prisma.conversationParticipant.findUniqueOrThrow({
        where: { conversationId_userId: { conversationId, userId } },
        select: { favorite: true, archived: true, pinnedAt: true, mutedUntil: true, saveMedia: true, lists: true },
      }),
      this.prisma.conversation.findUniqueOrThrow({ where: { id: conversationId }, select: { disappearSeconds: true, restricted: true } }),
      this.visible(userId, conversationId),
    ]);
    const [media, docs, links, starred, recent] = await Promise.all([
      ...KINDS.map((kind) => this.prisma.message.count({ where: { ...base, ...this.filter(kind) } })),
      this.prisma.message.count({ where: { ...base, stars: { some: { userId } } } }),
      this.prisma.message.findMany({ where: { ...base, ...this.filter("media") }, orderBy: { createdAt: "desc" }, take: 12, select: MESSAGE }),
    ] as const) as [number, number, number, number, any[]];
    return { ...mine, ...conversation, counts: { media, docs, links }, starred, recent };
  }

  async library(userId: string, conversationId: string, rawKind: unknown, before?: string) {
    const kind = KINDS.find((item) => item === rawKind);
    if (!kind) throw new BadRequestException("Unknown kind.");
    const base = await this.visible(userId, conversationId);
    const cursor = before ? new Date(before) : null;
    if (cursor && Number.isNaN(cursor.getTime())) throw new BadRequestException("Invalid message cursor.");
    const items = await this.prisma.message.findMany({
      where: { AND: [base, this.filter(kind), cursor ? { createdAt: { lt: cursor } } : {}] },
      orderBy: { createdAt: "desc" }, take: PAGE + 1, select: MESSAGE,
    });
    return { items: items.slice(0, PAGE), hasMore: items.length > PAGE };
  }

  async search(userId: string, conversationId: string, rawQuery: unknown) {
    const query = typeof rawQuery === "string" ? rawQuery.trim().slice(0, 100) : "";
    if (query.length < 2) return { items: [] };
    const base = await this.visible(userId, conversationId);
    // A percent sign or underscore is something people type, not a wildcard.
    const contains = query.replace(/[\\%_]/g, "\\$&");
    return { items: await this.prisma.message.findMany({ where: { ...base, body: { contains, mode: "insensitive", not: "[attachment]" } }, orderBy: { createdAt: "desc" }, take: 80, select: MESSAGE }) };
  }

  async starred(userId: string, conversationId: string) {
    const base = await this.visible(userId, conversationId);
    return { items: await this.prisma.message.findMany({ where: { ...base, stars: { some: { userId } } }, orderBy: { createdAt: "desc" }, take: 200, select: MESSAGE }) };
  }

  async star(userId: string, conversationId: string, messageId: string, on: boolean) {
    const message = await this.prisma.message.findFirst({ where: { id: messageId, conversationId, deletedAt: null }, select: { id: true } });
    if (!message) throw new NotFoundException("Message not found.");
    if (on) await this.prisma.messageStar.upsert({ where: { userId_messageId: { userId, messageId } }, create: { userId, messageId }, update: {} });
    else await this.prisma.messageStar.deleteMany({ where: { userId, messageId } });
    return { starred: on };
  }

  /** Empties the chat for this person only. */
  async clear(userId: string, conversationId: string) {
    const now = new Date();
    await this.prisma.conversationParticipant.update({ where: { conversationId_userId: { conversationId, userId } }, data: { clearedAt: now, lastReadAt: now } });
    await this.prisma.messageStar.deleteMany({ where: { userId, message: { conversationId } } });
    return { ok: true };
  }

  private async visible(userId: string, conversationId: string) {
    const mine = await this.prisma.conversationParticipant.findUnique({ where: { conversationId_userId: { conversationId, userId } }, select: { clearedAt: true } });
    return { conversationId, deletedAt: null, ...(mine?.clearedAt ? { createdAt: { gt: mine.clearedAt } } : {}) };
  }

  private filter(kind: Kind) {
    if (kind === "links") return { body: { contains: LINK, mode: "insensitive" as const } };
    return { attachments: { some: { mimeType: kind === "media" ? { startsWith: "image/" } : { equals: "application/pdf" } } } };
  }

  private async removeExpired() {
    try {
      const rows = await this.prisma.message.findMany({ where: { expiresAt: { lte: new Date() } }, take: 500, select: { id: true, conversationId: true, attachments: { select: { storageKey: true } } } });
      if (!rows.length) return;
      await this.prisma.message.deleteMany({ where: { id: { in: rows.map((row) => row.id) } } });
      const root = process.env.MEDIA_STORAGE_DIR || "/var/lib/wasl/media";
      for (const row of rows) {
        for (const file of row.attachments) await unlink(join(root, file.storageKey)).catch(() => undefined);
        this.gateway.broadcastMessageDeleted(row.conversationId, { id: row.id, deletedAt: new Date() });
      }
    } catch (error) {
      this.logger.warn(`Could not remove expired messages: ${error instanceof Error ? error.message : error}`);
    }
  }
}
