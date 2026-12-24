import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Put, Query, UseGuards, UploadedFile, UseInterceptors, BadRequestException, StreamableFile } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { createReadStream } from "node:fs";
import { mkdir, writeFile, unlink } from "node:fs/promises";
import { createHash, randomUUID } from "node:crypto";
import { basename, extname, join } from "node:path";
import { PrismaService } from "../prisma/prisma.service";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { CurrentSession, WaslSession } from "../auth/current-session.decorator";
import { CreateDirectDto } from "./dto/create-direct.dto";
import { SendMessageDto } from "./dto/send-message.dto";
import { EditMessageDto } from "./dto/edit-message.dto";
import { ConversationPreferencesDto, ConversationRulesDto } from "./dto/conversation-preferences.dto";
import { LibraryService } from "./library.service";
import { expiryOf, MessagingGateway } from "./messaging.gateway";
import { detectImage, detectVoice } from "../common/file-type";

const MAX_VOICE_MS = 15 * 60_000;

@Controller("conversations")
@UseGuards(SessionAuthGuard)
export class MessagingController {
  constructor(private readonly prisma: PrismaService, private readonly gateway: MessagingGateway, private readonly library: LibraryService) {}

  @Post("direct")
  async createDirect(@CurrentSession() session: WaslSession, @Body() dto: CreateDirectDto) {
    const target = await this.prisma.user.findFirst({
      where: dto.username ? { profile: { username: dto.username } } : { waslId: dto.targetWaslId },
      select: { id: true },
    });
    if (!target) throw new NotFoundException(dto.username ? "Username was not found." : "WASL ID was not found.");
    // A chat with yourself holds personal notes.
    if (target.id === session.userId) return this.prisma.conversation.upsert({
      where: { directKey: `self:${target.id}` },
      create: { type: "DIRECT", directKey: `self:${target.id}`, participants: { create: [{ userId: target.id }] } },
      update: {}, select: { id: true, type: true, createdAt: true },
    });
    await this.assertNotBlocked(session.userId, target.id);

    const directKey = [session.userId, target.id].sort().join(":");
    const conversation = await this.prisma.conversation.upsert({
      where: { directKey },
      create: {
        type: "DIRECT",
        directKey,
        participants: {
          create: [{ userId: session.userId }, { userId: target.id }],
        },
      },
      update: {},
      select: { id: true, type: true, createdAt: true },
    });
    return conversation;
  }

  @Get()
  async list(@CurrentSession() session: WaslSession) {
    const blocks = await this.prisma.userBlock.findMany({
      where: { OR: [{ blockerId: session.userId }, { blockedId: session.userId }] },
      select: { blockerId: true, blockedId: true },
    });
    const blockedIds = blocks.map(block => block.blockerId === session.userId ? block.blockedId : block.blockerId);
    const rows = await this.prisma.conversation.findMany({
      where: {
        participants: { some: { userId: session.userId } },
        ...(blockedIds.length ? { NOT: { participants: { some: { userId: { in: blockedIds } } } } } : {}),
      },
      orderBy: { updatedAt: "desc" },
      include: {
        participants: {
          select: {
            userId: true,
            favorite: true, mutedUntil: true, clearedAt: true, pinnedAt: true, archived: true, saveMedia: true, lists: true,
            lastReadAt: true,
            user: {
              select: {
                waslId: true,
                profile: { select: { displayName: true, username: true, avatarUrl: true, verifiedAt: true } },
                privacy: { select: { profileVisibility: true, readReceipts: true } },
              },
            },
          },
        },
        messages: { where: { deletedAt: null }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 1,
          select: { id: true, body: true, senderId: true, createdAt: true,
            attachments: { select: { id: true, originalName: true, mimeType: true, size: true, durationMs: true } } } },
      },
    });
    const unread = await this.prisma.$queryRaw<{ conversationId: string; count: number }[]>`
      SELECT m.conversation_id AS "conversationId", COUNT(*)::int AS "count"
      FROM messages m
      JOIN conversation_participants p ON p.conversation_id = m.conversation_id AND p.user_id = ${session.userId}
      WHERE m.sender_id <> ${session.userId} AND m.deleted_at IS NULL
        AND (p.last_read_at IS NULL OR m.created_at > p.last_read_at)
        AND (p.cleared_at IS NULL OR m.created_at > p.cleared_at)
      GROUP BY m.conversation_id`;
    const unreadByConversation = new Map(unread.map((row) => [row.conversationId, row.count]));
    return rows.map(({ participants, messages, directKey, ...conversation }) => {
      const mine = participants.find((participant) => participant.userId === session.userId);
      const other = participants.find((participant) => participant.userId !== session.userId);
      return {
        ...conversation,
        self: directKey?.startsWith("self:") ?? false,
        favorite: mine?.favorite ?? false,
        pinnedAt: mine?.pinnedAt ?? null, archived: mine?.archived ?? false, mutedUntil: mine?.mutedUntil ?? null, saveMedia: mine?.saveMedia ?? false, lists: mine?.lists ?? [],
        unreadCount: unreadByConversation.get(conversation.id) ?? 0,
        peerReadAt: other && other.user.privacy?.readReceipts !== false ? other.lastReadAt : null,
        peer: other
          ? { waslId: other.user.waslId, username: other.user.profile?.username ?? null, profile: other.user.privacy?.profileVisibility === "NOBODY" ? null : other.user.profile }
          : null,
        lastMessage: messages[0] && (!mine?.clearedAt || messages[0].createdAt > mine.clearedAt) ? messages[0] : null,
      };
    });
  }

  @Patch(":id/preferences")
  async updatePreferences(
    @CurrentSession() session: WaslSession,
    @Param("id") conversationId: string,
    @Body() dto: ConversationPreferencesDto,
  ) {
    await this.assertMember(conversationId, session.userId);
    return this.prisma.conversationParticipant.update({
      where: { conversationId_userId: { conversationId, userId: session.userId } },
      data: {
        favorite: dto.favorite, archived: dto.archived, saveMedia: dto.saveMedia, lists: dto.lists,
        ...(dto.pinned === undefined ? {} : { pinnedAt: dto.pinned ? new Date() : null }),
        ...(dto.muteSeconds === undefined ? {} : { mutedUntil: dto.muteSeconds === 0 ? null : dto.muteSeconds < 0 ? new Date("9999-01-01T00:00:00Z") : new Date(Date.now() + dto.muteSeconds * 1000) }),
      },
      select: { favorite: true, archived: true, pinnedAt: true, mutedUntil: true, saveMedia: true, lists: true },
    });
  }

  @Patch(":id/rules")
  async updateRules(@CurrentSession() session: WaslSession, @Param("id") conversationId: string, @Body() dto: ConversationRulesDto) {
    await this.assertMember(conversationId, session.userId);
    const rules = await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { restricted: dto.restricted, ...(dto.disappearSeconds === undefined ? {} : { disappearSeconds: dto.disappearSeconds || null }) },
      select: { disappearSeconds: true, restricted: true },
    });
    this.gateway.notifyActivity(conversationId);
    return rules;
  }

  @Get(":id/details")
  async details(@CurrentSession() session: WaslSession, @Param("id") conversationId: string) {
    await this.assertMember(conversationId, session.userId);
    return this.library.details(session.userId, conversationId);
  }

  @Get(":id/library")
  async libraryItems(@CurrentSession() session: WaslSession, @Param("id") conversationId: string, @Query("kind") kind?: string, @Query("before") before?: string) {
    await this.assertMember(conversationId, session.userId);
    return this.library.library(session.userId, conversationId, kind, before);
  }

  @Get(":id/search")
  async search(@CurrentSession() session: WaslSession, @Param("id") conversationId: string, @Query("q") query?: string) {
    await this.assertMember(conversationId, session.userId);
    return this.library.search(session.userId, conversationId, query);
  }

  @Get(":id/starred")
  async starred(@CurrentSession() session: WaslSession, @Param("id") conversationId: string) {
    await this.assertMember(conversationId, session.userId);
    return this.library.starred(session.userId, conversationId);
  }

  @Post(":id/clear")
  async clear(@CurrentSession() session: WaslSession, @Param("id") conversationId: string) {
    await this.assertMember(conversationId, session.userId);
    return this.library.clear(session.userId, conversationId);
  }

  @Put(":id/messages/:messageId/star")
  async star(@CurrentSession() session: WaslSession, @Param("id") conversationId: string, @Param("messageId") messageId: string) {
    await this.assertMember(conversationId, session.userId);
    return this.library.star(session.userId, conversationId, messageId, true);
  }

  @Delete(":id/messages/:messageId/star")
  async unstar(@CurrentSession() session: WaslSession, @Param("id") conversationId: string, @Param("messageId") messageId: string) {
    await this.assertMember(conversationId, session.userId);
    return this.library.star(session.userId, conversationId, messageId, false);
  }

  /** People in a direct conversation count as contacts, so only NOBODY hides presence. */
  @Get(":id/presence")
  async presence(@CurrentSession() session: WaslSession, @Param("id") conversationId: string) {
    await this.assertMember(conversationId, session.userId);
    const other = await this.prisma.conversationParticipant.findFirst({
      where: { conversationId, userId: { not: session.userId } },
      select: { userId: true, user: { select: { privacy: { select: { lastSeenVisibility: true } } } } },
    });
    if (!other || other.user.privacy?.lastSeenVisibility === "NOBODY") return { online: false, lastSeenAt: null };
    const latest = await this.prisma.session.findFirst({
      where: { userId: other.userId },
      orderBy: { lastSeenAt: "desc" },
      select: { lastSeenAt: true },
    });
    return { online: await this.gateway.isOnline(other.userId), lastSeenAt: latest?.lastSeenAt ?? null };
  }

  @Post(":id/attachments")
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: 10 * 1024 * 1024, files: 1 } }))
  async uploadAttachment(
    @CurrentSession() session: WaslSession,
    @Param("id") conversationId: string,
    @UploadedFile() file?: any,
    @Body("durationMs") rawDuration?: string,
  ) {
    const { conversation: rules } = await this.assertMember(conversationId, session.userId);
    if (!file?.buffer || !Buffer.isBuffer(file.buffer)) throw new BadRequestException("A file is required.");
    // A duration marks a voice message.
    const durationMs = rawDuration === undefined ? null : Number(rawDuration);
    if (durationMs !== null && (!Number.isInteger(durationMs) || durationMs < 1 || durationMs > MAX_VOICE_MS)) {
      throw new BadRequestException("Invalid voice message duration.");
    }
    const detected = durationMs === null ? this.detectAllowedFile(file.buffer) : detectVoice(file.buffer);
    if (!detected) throw new BadRequestException("Only JPEG, PNG, WebP images, PDF documents and voice messages are supported.");
    const root = process.env.MEDIA_STORAGE_DIR || "/var/lib/wasl/media";
    const storageKey = `${randomUUID()}.${detected.extension}`;
    const destination = join(root, storageKey);
    await mkdir(root, { recursive: true, mode: 0o750 });
    await writeFile(destination, file.buffer, { flag: "wx", mode: 0o640 });
    try {
      const originalName = basename(String(file.originalname || "file")).replace(/[\u0000-\u001f\u007f]/g, "").slice(0, 255) || "file";
      const sha256 = createHash("sha256").update(file.buffer).digest("hex");
      const result = await this.prisma.$transaction(async (tx: any) => {
        const message = await tx.message.create({
          data: { conversationId, senderId: session.userId, body: "[attachment]", ...expiryOf(rules) },
          select: { id: true, conversationId: true, senderId: true, body: true, createdAt: true },
        });
        const attachment = await tx.messageAttachment.create({
          data: { messageId: message.id, uploaderId: session.userId, storageKey, originalName, mimeType: detected.mimeType, size: file.size, sha256, durationMs },
          select: { id: true, originalName: true, mimeType: true, size: true, sha256: true, durationMs: true, createdAt: true },
        });
        await tx.conversation.update({ where: { id: conversationId }, data: { updatedAt: new Date() } });
        return { message, attachment };
      });
      this.gateway.broadcastMessage(conversationId, { ...result.message, attachment: result.attachment });
      return result;
    } catch (error) {
      await unlink(destination).catch(() => undefined);
      throw error;
    }
  }

  @Get(":id/attachments/:attachmentId")
  async downloadAttachment(
    @CurrentSession() session: WaslSession,
    @Param("id") conversationId: string,
    @Param("attachmentId") attachmentId: string,
  ) {
    await this.assertMember(conversationId, session.userId);
    const attachment = await this.prisma.messageAttachment.findFirst({
      where: { id: attachmentId, message: { conversationId, deletedAt: null } },
      select: { storageKey: true, originalName: true, mimeType: true },
    });
    if (!attachment) throw new NotFoundException("Attachment not found.");
    const root = process.env.MEDIA_STORAGE_DIR || "/var/lib/wasl/media";
    return new StreamableFile(createReadStream(join(root, attachment.storageKey)), {
      type: attachment.mimeType,
      disposition: `attachment; filename="attachment"; filename*=UTF-8''${encodeURIComponent(attachment.originalName)}`,
    });
  }

  private detectAllowedFile(buffer: Buffer): { mimeType: string; extension: string } | null {
    const image = detectImage(buffer);
    if (image) return image;
    if (buffer.length >= 5 && buffer.toString("ascii", 0, 5) === "%PDF-") return { mimeType: "application/pdf", extension: "pdf" };
    return null;
  }

  @Post(":id/messages")
  async send(
    @CurrentSession() session: WaslSession,
    @Param("id") conversationId: string,
    @Body() dto: SendMessageDto,
  ) {
    const { conversation: rules } = await this.assertMember(conversationId, session.userId);
    const message = await this.prisma.message.create({
      data: { conversationId, senderId: session.userId, body: dto.body.trim(), ...expiryOf(rules) },
      select: { id: true, conversationId: true, senderId: true, body: true, createdAt: true },
    });
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });
    this.gateway.broadcastMessage(conversationId, message);
    return message;
  }

  @Patch(":id/messages/:messageId")
  async editMessage(
    @CurrentSession() session: WaslSession,
    @Param("id") conversationId: string,
    @Param("messageId") messageId: string,
    @Body() dto: EditMessageDto,
  ) {
    await this.assertMember(conversationId, session.userId);
    const existing = await this.prisma.message.findFirst({
      where: { id: messageId, conversationId, senderId: session.userId, deletedAt: null },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException("Message not found.");
    const body = dto.body.trim();
    if (!body) throw new BadRequestException("Message cannot be empty.");
    const message = await this.prisma.message.update({
      where: { id: messageId },
      data: { body, editedAt: new Date() },
      select: { id: true, conversationId: true, senderId: true, body: true, createdAt: true, editedAt: true },
    });
    this.gateway.broadcastMessageUpdated(conversationId, message);
    return message;
  }

  @Delete(":id/messages/:messageId")
  async deleteMessage(
    @CurrentSession() session: WaslSession,
    @Param("id") conversationId: string,
    @Param("messageId") messageId: string,
  ) {
    await this.assertMember(conversationId, session.userId);
    const existing = await this.prisma.message.findFirst({
      where: { id: messageId, conversationId, senderId: session.userId, deletedAt: null },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException("Message not found.");
    const deletedAt = new Date();
    const message = await this.prisma.message.update({
      where: { id: messageId },
      data: { body: "This message was deleted.", deletedAt },
      select: { id: true, conversationId: true, senderId: true, body: true, createdAt: true, deletedAt: true },
    });
    this.gateway.broadcastMessageDeleted(conversationId, { id: message.id, deletedAt });
    return { ok: true, message };
  }

  @Get(":id/messages")
  async history(
    @CurrentSession() session: WaslSession,
    @Param("id") conversationId: string,
    @Query("before") before?: string,
    @Query("beforeId") beforeId?: string,
  ) {
    const { clearedAt } = await this.assertMember(conversationId, session.userId);
    const beforeDate = before ? new Date(before) : undefined;
    if ((before && (!beforeDate || Number.isNaN(beforeDate.getTime()))) || (!!before !== !!beforeId)) {
      throw new BadRequestException("Invalid message cursor.");
    }
    const messages = await this.prisma.message.findMany({
      where: {
        conversationId,
        deletedAt: null,
        ...(clearedAt ? { createdAt: { gt: clearedAt } } : {}),
        ...(beforeDate && beforeId ? {
          OR: [
            { createdAt: { lt: beforeDate } },
            { createdAt: beforeDate, id: { lt: beforeId } },
          ],
        } : {}),
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 51,
      select: { id: true, senderId: true, body: true, createdAt: true, editedAt: true, stars: { where: { userId: session.userId }, select: { userId: true } },
        attachments: { select: { id: true, originalName: true, mimeType: true, size: true, durationMs: true, createdAt: true } } },
    });
    const hasMore = messages.length > 50;
    if (hasMore) messages.pop();
    return { items: messages.reverse().map(({ stars, ...message }) => ({ ...message, starred: !!stars?.length })), hasMore };
  }

  private async assertMember(conversationId: string, userId: string) {
    const membership = await this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
      select: { id: true, clearedAt: true, conversation: { select: { disappearSeconds: true, participants: { select: { userId: true } } } } },
    });
    if (!membership) throw new NotFoundException("Conversation not found.");
    for (const participant of membership.conversation?.participants ?? []) {
      if (participant.userId !== userId) await this.assertNotBlocked(userId, participant.userId);
    }
    return membership;
  }

  private async assertNotBlocked(userId: string, otherUserId: string) {
    const block = await this.prisma.userBlock.findFirst({
      where: { OR: [
        { blockerId: userId, blockedId: otherUserId },
        { blockerId: otherUserId, blockedId: userId },
      ] },
      select: { id: true },
    });
    if (block) throw new NotFoundException("Conversation not found.");
  }
}
