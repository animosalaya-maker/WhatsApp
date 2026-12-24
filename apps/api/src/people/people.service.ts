import { BadRequestException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnApplicationShutdown } from "@nestjs/common";
import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { detectImage } from "../common/file-type";
import { MessagingGateway } from "../messaging/messaging.gateway";
import { PrismaService } from "../prisma/prisma.service";
import { profileMediaRoot } from "../profile/profile-media.controller";

const STATUS_HOURS = 24;
const MAX_ACTIVE_STATUSES = 30;
const STATUS_FIELDS = { id: true, body: true, imageUrl: true, createdAt: true, expiresAt: true } as const;

@Injectable()
export class PeopleService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(PeopleService.name);
  private cleanup?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService, private readonly gateway: MessagingGateway) {}

  onApplicationBootstrap() {
    this.cleanup = setInterval(() => { void this.removeExpired(); }, 15 * 60_000);
  }

  onApplicationShutdown() { if (this.cleanup) clearInterval(this.cleanup); }

  async view(viewerId: string, waslId: string) {
    const user = await this.prisma.user.findUnique({ where: { waslId }, select: { id: true, waslId: true, profile: true, privacy: true } });
    if (!user || user.id === viewerId) throw new NotFoundException("User not found.");
    const [blocks, conversation] = await Promise.all([
      this.prisma.userBlock.findMany({ where: { OR: [{ blockerId: viewerId, blockedId: user.id }, { blockerId: user.id, blockedId: viewerId }] }, select: { blockerId: true } }),
      this.prisma.conversation.findUnique({ where: { directKey: [viewerId, user.id].sort().join(":") }, select: { id: true } }),
    ]);
    const blockedByMe = blocks.some((block) => block.blockerId === viewerId);
    // Whoever blocked the viewer looks like a person without any details.
    const hidden = blocks.length > 0;
    const trusted = !hidden && (await this.trusted(user.id, [viewerId])).has(viewerId);
    const allowed = (visibility: string | undefined, fallback: string, contact: boolean) => {
      const value = visibility ?? fallback;
      return !hidden && (value === "EVERYONE" || (value === "CONTACTS" && contact));
    };
    const { profile, privacy } = user;
    const showProfile = allowed(privacy?.profileVisibility, "EVERYONE", !!conversation);
    const showAbout = allowed(privacy?.aboutVisibility, "CONTACTS", !!conversation);
    const showPresence = allowed(privacy?.lastSeenVisibility, "CONTACTS", !!conversation);
    const [online, latest, statuses] = await Promise.all([
      showPresence ? this.gateway.isOnline(user.id) : false,
      showPresence ? this.prisma.session.findFirst({ where: { userId: user.id }, orderBy: { lastSeenAt: "desc" }, select: { lastSeenAt: true } }) : null,
      trusted && privacy?.statusVisibility !== "NOBODY" ? this.active([user.id]) : [],
    ]);
    return {
      waslId: user.waslId,
      username: profile?.username ?? null,
      verified: !!profile?.verifiedAt,
      displayName: showProfile ? (profile?.displayName ?? null) : null,
      avatarUrl: showProfile ? (profile?.avatarUrl ?? null) : null,
      coverUrl: showProfile ? (profile?.coverUrl ?? null) : null,
      bio: showAbout ? (profile?.bio ?? null) : null,
      links: showAbout ? (profile?.links ?? []) : [],
      phone: allowed(privacy?.phoneVisibility, "CONTACTS", trusted) ? (profile?.phone ?? null) : null,
      online,
      lastSeenAt: latest?.lastSeenAt ?? null,
      statuses: statuses.map(({ userId: _owner, ...status }) => status),
      conversationId: conversation?.id ?? null,
      blockedByMe,
    };
  }

  /** My own statuses and those of people who have written to me, newest person first. */
  async feed(userId: string) {
    const others = await this.prisma.conversationParticipant.findMany({
      where: { userId: { not: userId }, conversation: { type: "DIRECT", participants: { some: { userId } } } },
      select: { userId: true, user: { select: { waslId: true, profile: { select: { displayName: true, username: true, avatarUrl: true } }, privacy: { select: { profileVisibility: true, statusVisibility: true } } } } },
    });
    const ids = others.map((item) => item.userId);
    const [posts, blocks, writers] = await Promise.all([
      this.active([userId, ...ids]),
      this.prisma.userBlock.findMany({ where: { OR: [{ blockerId: userId }, { blockedId: userId }] }, select: { blockerId: true, blockedId: true } }),
      this.prisma.message.findMany({
        where: { senderId: { in: ids }, conversation: { type: "DIRECT", participants: { some: { userId } } } },
        distinct: ["senderId"], select: { senderId: true },
      }),
    ]);
    const blocked = new Set(blocks.flatMap((block) => [block.blockerId, block.blockedId]));
    const wrote = new Set(writers.map((item) => item.senderId));
    const of = (id: string) => posts.filter((post) => post.userId === id).map(({ userId: _owner, ...post }) => post);
    return {
      mine: of(userId),
      people: others
        .filter((item) => !blocked.has(item.userId) && wrote.has(item.userId) && item.user.privacy?.statusVisibility !== "NOBODY")
        .map((item) => ({
          waslId: item.user.waslId,
          username: item.user.profile?.username ?? null,
          displayName: item.user.privacy?.profileVisibility === "NOBODY" ? null : (item.user.profile?.displayName ?? null),
          avatarUrl: item.user.privacy?.profileVisibility === "NOBODY" ? null : (item.user.profile?.avatarUrl ?? null),
          statuses: of(item.userId),
        }))
        .filter((item) => item.statuses.length)
        .sort((a, b) => b.statuses[b.statuses.length - 1].createdAt.getTime() - a.statuses[a.statuses.length - 1].createdAt.getTime()),
    };
  }

  async post(userId: string, rawBody: unknown, file?: { buffer?: Buffer }) {
    const body = typeof rawBody === "string" ? rawBody.trim() : "";
    if (body.length > 500) throw new BadRequestException("Status text is too long.");
    if (!body && !file) throw new BadRequestException("A status needs text or a picture.");
    const detected = file && Buffer.isBuffer(file.buffer) ? detectImage(file.buffer) : null;
    if (file && !detected) throw new BadRequestException("Only JPEG, PNG and WebP images are supported.");
    if ((await this.prisma.statusPost.count({ where: { userId, expiresAt: { gt: new Date() } } })) >= MAX_ACTIVE_STATUSES) throw new BadRequestException("Too many active statuses.");
    let key: string | null = null;
    if (detected) {
      key = `${randomUUID()}.${detected.extension}`;
      await mkdir(profileMediaRoot(), { recursive: true, mode: 0o750 });
      await writeFile(join(profileMediaRoot(), key), file!.buffer!, { flag: "wx", mode: 0o640 });
    }
    try {
      return await this.prisma.statusPost.create({
        data: { userId, body: body || null, imageUrl: key && `/media/profile/${key}`, expiresAt: new Date(Date.now() + STATUS_HOURS * 3_600_000) },
        select: STATUS_FIELDS,
      });
    } catch (error) {
      if (key) await unlink(join(profileMediaRoot(), key)).catch(() => undefined);
      throw error;
    }
  }

  async remove(userId: string, id: string) {
    const post = await this.prisma.statusPost.findFirst({ where: { id, userId }, select: { id: true, imageUrl: true } });
    if (!post) throw new NotFoundException("Status not found.");
    await this.prisma.statusPost.delete({ where: { id } });
    await this.deleteImage(post.imageUrl);
    return { ok: true };
  }

  /**
   * People the owner has written to. Knowing a username is enough to open a chat,
   * so an unanswered stranger must not see statuses or a phone number.
   */
  private async trusted(ownerId: string, viewerIds: string[]) {
    const rows = await this.prisma.conversationParticipant.findMany({
      where: { userId: { in: viewerIds }, conversation: { type: "DIRECT", messages: { some: { senderId: ownerId } } } },
      select: { userId: true },
    });
    return new Set(rows.map((row) => row.userId));
  }

  private active(userIds: string[]) {
    return this.prisma.statusPost.findMany({ where: { userId: { in: userIds }, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "asc" }, select: { ...STATUS_FIELDS, userId: true } });
  }

  private async removeExpired() {
    try {
      const expired = await this.prisma.statusPost.findMany({ where: { expiresAt: { lte: new Date() } }, take: 500, select: { id: true, imageUrl: true } });
      if (!expired.length) return;
      await this.prisma.statusPost.deleteMany({ where: { id: { in: expired.map((post) => post.id) } } });
      for (const post of expired) await this.deleteImage(post.imageUrl);
    } catch (error) {
      this.logger.warn(`Status cleanup failed: ${error instanceof Error ? error.message : error}`);
    }
  }

  private async deleteImage(url: string | null) {
    if (url) await unlink(join(profileMediaRoot(), basename(url))).catch(() => undefined);
  }
}
