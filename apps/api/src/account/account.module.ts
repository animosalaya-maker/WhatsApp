import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, Injectable, Logger, Module, NotFoundException, Param, Post, UseGuards } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { AccountProvider, Prisma } from "@prisma/client";
import { IsEmail, IsIn, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { unlink } from "node:fs/promises";
import { basename, join } from "node:path";
import { CurrentSession, WaslSession } from "../auth/current-session.decorator";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { hashPassword, verifyPassword } from "../common/password";
import { Trim } from "../common/trim.decorator";
import { isOwner } from "../config";
import { MessagingGateway } from "../messaging/messaging.gateway";
import { MessagingModule } from "../messaging/messaging.module";
import { PrismaService } from "../prisma/prisma.service";
import { profileMediaRoot } from "../profile/profile-media.controller";
import { removeFiles } from "../reels/reel-storage";

class PasswordDto {
  @IsString() @MaxLength(128) current!: string;
  @IsString() @MinLength(10) @MaxLength(128) next!: string;
}
class EmailDto {
  @IsString() @MaxLength(128) password!: string;
  @Trim() @IsEmail() email!: string;
}
class DeleteDto {
  @IsOptional() @IsString() @MaxLength(128) password?: string;
  @IsOptional() @Trim() @IsString() @MaxLength(25) username?: string;
}
class VerificationDto {
  @Trim() @IsString() @MinLength(3) @MaxLength(80) fullName!: string;
  @IsIn(["PERSON", "CREATOR", "BUSINESS", "ORGANIZATION"]) category!: string;
  @IsOptional() @Trim() @IsString() @MaxLength(500) details?: string;
}
class ReviewDto {
  @IsIn(["APPROVED", "REJECTED"]) status!: "APPROVED" | "REJECTED";
}

const ASK_AGAIN_DAYS = 30;

@Injectable()
export class AccountService {
  private readonly logger = new Logger(AccountService.name);

  constructor(private readonly prisma: PrismaService, private readonly gateway: MessagingGateway) {}

  async view(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { createdAt: true, accounts: true, profile: { select: { verifiedAt: true } }, verification: { select: { status: true, createdAt: true } } } });
    const email = user.accounts.find((account) => account.provider === AccountProvider.EMAIL);
    return {
      email: email?.providerAccountId ?? null,
      hasPassword: !!email?.passwordHash,
      google: user.accounts.some((account) => account.provider === AccountProvider.GOOGLE),
      createdAt: user.createdAt,
      verified: !!user.profile?.verifiedAt,
      verification: user.verification,
    };
  }

  /** The account that signs in with an email, after checking its password. */
  private async confirmed(userId: string, password: string) {
    const account = await this.prisma.account.findFirst({ where: { userId, provider: AccountProvider.EMAIL } });
    if (!account?.passwordHash) throw new BadRequestException("This account has no password.");
    if (!(await verifyPassword(password, account.passwordHash))) throw new ForbiddenException("The password is incorrect.");
    return account;
  }

  /** Signs out every other device, because one of them may be the reason for the change. */
  async changePassword(session: WaslSession, dto: PasswordDto) {
    const account = await this.confirmed(session.userId, dto.current);
    await this.prisma.account.update({ where: { id: account.id }, data: { passwordHash: await hashPassword(dto.next) } });
    const others = await this.prisma.session.findMany({ where: { userId: session.userId, status: "ACTIVE", id: { not: session.id } }, select: { id: true } });
    await this.prisma.session.updateMany({ where: { id: { in: others.map((item) => item.id) } }, data: { status: "REVOKED", revokedAt: new Date() } });
    for (const { id } of others) this.gateway.disconnectSession(id);
    return { ok: true, signedOut: others.length };
  }

  async changeEmail(userId: string, dto: EmailDto) {
    const account = await this.confirmed(userId, dto.password);
    const email = dto.email.toLowerCase();
    try {
      await this.prisma.account.update({ where: { id: account.id }, data: { providerAccountId: email, ...(email === account.providerAccountId ? {} : { verifiedAt: null }) } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") throw new ConflictException("An account with this email already exists.");
      throw error;
    }
    return { email };
  }

  /** Removes the person, everything they wrote and every file they uploaded. */
  async remove(userId: string, dto: DeleteDto) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        profile: { select: { username: true, avatarUrl: true, coverUrl: true } },
        accounts: { select: { passwordHash: true } }, sessions: { where: { status: "ACTIVE" }, select: { id: true } },
        attachments: { select: { storageKey: true } }, statuses: { select: { imageUrl: true } }, reels: { select: { videoKey: true, coverKey: true } },
      },
    });
    // People who sign in with Google have no password and type their username instead.
    if (user.accounts.some((account) => account.passwordHash)) await this.confirmed(userId, dto.password ?? "");
    else if (!user.profile?.username || dto.username?.replace(/^@/, "").toLowerCase() !== user.profile.username) throw new ForbiddenException("The username does not match.");

    const chats = (await this.prisma.conversationParticipant.findMany({ where: { userId }, select: { conversationId: true } })).map((item) => item.conversationId);
    await this.prisma.$transaction([
      this.prisma.user.delete({ where: { id: userId } }),
      // Chats in which the other person never wrote would stay behind empty.
      this.prisma.conversation.deleteMany({ where: { id: { in: chats }, messages: { none: {} } } }),
    ]);
    for (const { id } of user.sessions) this.gateway.disconnectSession(id);

    const media = process.env.MEDIA_STORAGE_DIR || "/var/lib/wasl/media";
    const pictures = [user.profile?.avatarUrl, user.profile?.coverUrl, ...user.statuses.map((post) => post.imageUrl)].filter((url): url is string => !!url?.startsWith("/media/profile/"));
    const files = [...user.attachments.map((item) => join(media, item.storageKey)), ...pictures.map((url) => join(profileMediaRoot(), basename(url)))];
    for (const file of files) await unlink(file).catch((error) => { if (error?.code !== "ENOENT") this.logger.warn(`Could not delete a file: ${error?.code}`); });
    await removeFiles(...user.reels.flatMap((reel) => [reel.videoKey, reel.coverKey]));
    return { ok: true };
  }

  async requestBadge(userId: string, dto: VerificationDto) {
    const [profile, earlier] = await Promise.all([
      this.prisma.profile.findUnique({ where: { userId }, select: { verifiedAt: true } }),
      this.prisma.verificationRequest.findUnique({ where: { userId } }),
    ]);
    if (profile?.verifiedAt) throw new ConflictException("This account already has the badge.");
    if (earlier?.status === "PENDING") throw new ConflictException("Your request is being reviewed.");
    if (earlier?.reviewedAt && Date.now() - earlier.reviewedAt.getTime() < ASK_AGAIN_DAYS * 86_400_000) throw new ConflictException("You can ask for the badge again after 30 days.");
    const data = { fullName: dto.fullName, category: dto.category, details: dto.details || null, status: "PENDING", createdAt: new Date(), reviewedAt: null };
    const request = await this.prisma.verificationRequest.upsert({ where: { userId }, create: { userId, ...data }, update: data });
    return { status: request.status, createdAt: request.createdAt };
  }

  private async assertOwner(userId: string) {
    const user = await this.prisma.user.findUnique({ where: { id: userId }, select: { waslId: true } });
    // The same answer as for an address that does not exist.
    if (!user || !isOwner(user.waslId)) throw new NotFoundException("Not found.");
  }

  async badgeRequests(userId: string) {
    await this.assertOwner(userId);
    const rows = await this.prisma.verificationRequest.findMany({
      where: { status: "PENDING" }, orderBy: { createdAt: "asc" }, take: 100,
      select: { id: true, fullName: true, category: true, details: true, createdAt: true, user: { select: { waslId: true, createdAt: true, profile: { select: { displayName: true, username: true, avatarUrl: true, bio: true, links: true } }, _count: { select: { followers: true, reels: true } } } } },
    });
    return rows.map(({ user, ...row }) => ({ ...row, waslId: user.waslId, joinedAt: user.createdAt, ...user.profile, followers: user._count.followers, reels: user._count.reels }));
  }

  async review(userId: string, id: string, status: "APPROVED" | "REJECTED") {
    await this.assertOwner(userId);
    const request = await this.prisma.verificationRequest.findFirst({ where: { id, status: "PENDING" }, select: { userId: true } });
    if (!request) throw new NotFoundException("Request not found.");
    const now = new Date();
    await this.prisma.$transaction([
      this.prisma.verificationRequest.update({ where: { id }, data: { status, reviewedAt: now } }),
      this.prisma.profile.update({ where: { userId: request.userId }, data: { verifiedAt: status === "APPROVED" ? now : null } }),
    ]);
    return { ok: true };
  }
}

@Controller("account")
@UseGuards(SessionAuthGuard)
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @Get()
  view(@CurrentSession() session: WaslSession) { return this.account.view(session.userId); }

  @Post("password")
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  password(@CurrentSession() session: WaslSession, @Body() dto: PasswordDto) { return this.account.changePassword(session, dto); }

  @Post("email")
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  email(@CurrentSession() session: WaslSession, @Body() dto: EmailDto) { return this.account.changeEmail(session.userId, dto); }

  @Delete()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  remove(@CurrentSession() session: WaslSession, @Body() dto: DeleteDto) { return this.account.remove(session.userId, dto); }

  @Post("badge")
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  requestBadge(@CurrentSession() session: WaslSession, @Body() dto: VerificationDto) { return this.account.requestBadge(session.userId, dto); }

  @Get("badge/requests")
  badgeRequests(@CurrentSession() session: WaslSession) { return this.account.badgeRequests(session.userId); }

  @Post("badge/requests/:id")
  @HttpCode(200)
  review(@CurrentSession() session: WaslSession, @Param("id") id: string, @Body() dto: ReviewDto) { return this.account.review(session.userId, id, dto.status); }
}

@Module({ imports: [MessagingModule], controllers: [AccountController], providers: [SessionAuthGuard, AccountService] })
export class AccountModule {}
