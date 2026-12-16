import { Body, Controller, Get, NotFoundException, Param, Post, Query, UseGuards, ForbiddenException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { CurrentSession, WaslSession } from "../auth/current-session.decorator";
import { CreateDirectDto } from "./dto/create-direct.dto";
import { SendMessageDto } from "./dto/send-message.dto";
import { MessagingGateway } from "./messaging.gateway";

@Controller("conversations")
@UseGuards(SessionAuthGuard)
export class MessagingController {
  constructor(private readonly prisma: PrismaService, private readonly gateway: MessagingGateway) {}

  @Post("direct")
  async createDirect(@CurrentSession() session: WaslSession, @Body() dto: CreateDirectDto) {
    const target = await this.prisma.user.findUnique({
      where: { waslId: dto.targetWaslId },
      select: { id: true },
    });
    if (!target) throw new NotFoundException("WASL ID was not found.");
    if (target.id === session.userId) throw new ForbiddenException("You cannot start a direct conversation with yourself.");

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
    const rows = await this.prisma.conversation.findMany({
      where: { participants: { some: { userId: session.userId } } },
      orderBy: { updatedAt: "desc" },
      include: {
        participants: {
          where: { userId: { not: session.userId } },
          select: {
            user: {
              select: {
                waslId: true,
                profile: { select: { displayName: true, username: true, avatarUrl: true } },
              },
            },
          },
        },
        messages: { where: { deletedAt: null }, orderBy: { createdAt: "desc" }, take: 1,
          select: { id: true, body: true, senderId: true, createdAt: true } },
      },
    });
    return rows.map(({ participants, messages, ...conversation }) => ({
      ...conversation,
      peer: participants[0]?.user ?? null,
      lastMessage: messages[0] ?? null,
    }));
  }

  @Post(":id/messages")
  async send(
    @CurrentSession() session: WaslSession,
    @Param("id") conversationId: string,
    @Body() dto: SendMessageDto,
  ) {
    await this.assertMember(conversationId, session.userId);
    const message = await this.prisma.message.create({
      data: { conversationId, senderId: session.userId, body: dto.body.trim() },
      select: { id: true, conversationId: true, senderId: true, body: true, createdAt: true },
    });
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });
    this.gateway.broadcastMessage(conversationId, message);
    return message;
  }

  @Get(":id/messages")
  async history(
    @CurrentSession() session: WaslSession,
    @Param("id") conversationId: string,
    @Query("before") before?: string,
  ) {
    await this.assertMember(conversationId, session.userId);
    const beforeDate = before ? new Date(before) : undefined;
    if (before && (!beforeDate || Number.isNaN(beforeDate.getTime()))) {
      throw new NotFoundException("Invalid message cursor.");
    }
    const messages = await this.prisma.message.findMany({
      where: {
        conversationId,
        deletedAt: null,
        ...(beforeDate ? { createdAt: { lt: beforeDate } } : {}),
      },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, senderId: true, body: true, createdAt: true, editedAt: true },
    });
    return { items: messages.reverse(), hasMore: messages.length === 50 };
  }

  private async assertMember(conversationId: string, userId: string) {
    const membership = await this.prisma.conversationParticipant.findUnique({
      where: { conversationId_userId: { conversationId, userId } },
      select: { id: true },
    });
    if (!membership) throw new NotFoundException("Conversation not found.");
  }
}
