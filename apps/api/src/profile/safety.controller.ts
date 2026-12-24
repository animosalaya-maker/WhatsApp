import { Body, Controller, Delete, Get, NotFoundException, Param, Post, UseGuards, BadRequestException, ConflictException, Patch } from "@nestjs/common";
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from "class-validator";
import { Prisma } from "@prisma/client";
import { Throttle } from "@nestjs/throttler";
import { PrismaService } from "../prisma/prisma.service";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { CurrentSession, WaslSession } from "../auth/current-session.decorator";

class BlockUserDto {
  @IsString()
  @MaxLength(24)
  targetWaslId!: string;
}
class PrivacySettingsDto {
  @IsOptional()
  @IsIn(["EVERYONE", "CONTACTS", "NOBODY"])
  lastSeenVisibility?: "EVERYONE" | "CONTACTS" | "NOBODY";

  @IsOptional()
  @IsIn(["EVERYONE", "CONTACTS", "NOBODY"])
  profileVisibility?: "EVERYONE" | "CONTACTS" | "NOBODY";

  @IsOptional()
  @IsIn(["EVERYONE", "CONTACTS", "NOBODY"])
  aboutVisibility?: "EVERYONE" | "CONTACTS" | "NOBODY";

  @IsOptional()
  @IsIn(["EVERYONE", "CONTACTS", "NOBODY"])
  phoneVisibility?: "EVERYONE" | "CONTACTS" | "NOBODY";

  @IsOptional()
  @IsIn(["EVERYONE", "CONTACTS", "NOBODY"])
  callVisibility?: "EVERYONE" | "CONTACTS" | "NOBODY";

  @IsOptional()
  @IsIn(["CONTACTS", "NOBODY"])
  statusVisibility?: "CONTACTS" | "NOBODY";

  @IsOptional()
  @IsBoolean()
  readReceipts?: boolean;
}
class ReportUserDto {
  @IsString()
  @MaxLength(24)
  targetWaslId!: string;
  @IsIn(["SPAM", "HARASSMENT", "IMPERSONATION", "INAPPROPRIATE_CONTENT", "OTHER"])
  reason!: string;
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  details?: string;
}

@Controller("safety")
@UseGuards(SessionAuthGuard)
export class SafetyController {
  constructor(private readonly prisma: PrismaService) {}

  @Get("privacy")
  async getPrivacy(@CurrentSession() session: WaslSession) {
    return this.prisma.userPrivacySettings.upsert({
      where: { userId: session.userId },
      create: { userId: session.userId },
      update: {},
      select: { lastSeenVisibility: true, profileVisibility: true, aboutVisibility: true, phoneVisibility: true, callVisibility: true, statusVisibility: true, readReceipts: true },
    });
  }

  @Patch("privacy")
  async updatePrivacy(@CurrentSession() session: WaslSession, @Body() dto: PrivacySettingsDto) {
    return this.prisma.userPrivacySettings.upsert({
      where: { userId: session.userId },
      create: { userId: session.userId, ...dto },
      update: { ...dto },
      select: { lastSeenVisibility: true, profileVisibility: true, aboutVisibility: true, phoneVisibility: true, callVisibility: true, statusVisibility: true, readReceipts: true },
    });
  }

  @Get("blocks")
  async listBlocks(@CurrentSession() session: WaslSession) {
    return this.prisma.userBlock.findMany({
      where: { blockerId: session.userId },
      orderBy: { createdAt: "desc" },
      select: { createdAt: true, blocked: { select: { waslId: true, profile: { select: { displayName: true, avatarUrl: true } } } } },
    });
  }

  @Post("blocks")
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async block(@CurrentSession() session: WaslSession, @Body() dto: BlockUserDto) {
    const target = await this.prisma.user.findUnique({ where: { waslId: dto.targetWaslId }, select: { id: true, waslId: true } });
    if (!target) throw new NotFoundException("User not found.");
    if (target.id === session.userId) throw new BadRequestException("You cannot block yourself.");
    try {
      await this.prisma.userBlock.create({ data: { blockerId: session.userId, blockedId: target.id } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("User is already blocked.");
      throw error;
    }
    return { ok: true, waslId: target.waslId };
  }

  @Delete("blocks/:waslId")
  async unblock(@CurrentSession() session: WaslSession, @Param("waslId") waslId: string) {
    const target = await this.prisma.user.findUnique({ where: { waslId }, select: { id: true } });
    if (!target) throw new NotFoundException("User not found.");
    const result = await this.prisma.userBlock.deleteMany({ where: { blockerId: session.userId, blockedId: target.id } });
    if (!result.count) throw new NotFoundException("Block not found.");
    return { ok: true };
  }

  @Post("reports")
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  async report(@CurrentSession() session: WaslSession, @Body() dto: ReportUserDto) {
    const target = await this.prisma.user.findUnique({ where: { waslId: dto.targetWaslId }, select: { id: true } });
    if (!target) throw new NotFoundException("User not found.");
    if (target.id === session.userId) throw new BadRequestException("You cannot report yourself.");
    const recentReport = await this.prisma.userReport.findFirst({
      where: { reporterId: session.userId, reportedId: target.id, createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
      select: { id: true },
    });
    if (recentReport) throw new ConflictException("You have already reported this user recently.");
    const report = await this.prisma.userReport.create({
      data: { reporterId: session.userId, reportedId: target.id, reason: dto.reason, details: dto.details?.trim() || null },
      select: { id: true, reason: true, status: true, createdAt: true },
    });
    return { ok: true, report };
  }
}
