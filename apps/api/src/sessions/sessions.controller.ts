import { Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, UseGuards } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { MessagingGateway } from "../messaging/messaging.gateway";
import { CurrentSession, WaslSession } from "../auth/current-session.decorator";

@Controller("sessions")
@UseGuards(SessionAuthGuard)
export class SessionsController {
  constructor(private readonly prisma: PrismaService, private readonly gateway: MessagingGateway) {}

  @Get()
  async list(@CurrentSession() current: WaslSession) {
    const sessions = await this.prisma.session.findMany({
      where: { userId: current.userId, status: "ACTIVE", expiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: "desc" },
      select: { id: true, deviceName: true, deviceType: true, lastSeenAt: true, createdAt: true, expiresAt: true },
    });
    return sessions.map(session => ({ ...session, isCurrent: session.id === current.id }));
  }

  @Delete("current")
  @HttpCode(204)
  async logout(@CurrentSession() current: WaslSession) {
    await this.prisma.session.update({
      where: { id: current.id },
      data: { status: "REVOKED", revokedAt: new Date() },
    });
    this.gateway.disconnectSession(current.id);
  }

  @Delete(":id")
  @HttpCode(204)
  async revoke(@CurrentSession() current: WaslSession, @Param("id") id: string) {
    const target = await this.prisma.session.findFirst({
      where: { id, userId: current.userId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!target) throw new NotFoundException("Active session not found.");
    await this.prisma.session.update({
      where: { id: target.id },
      data: { status: "REVOKED", revokedAt: new Date() },
    });
    this.gateway.disconnectSession(target.id);
  }
}
