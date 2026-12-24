import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, OnApplicationShutdown, ServiceUnavailableException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { detectImage } from "../common/file-type";
import { PrismaService } from "../prisma/prisma.service";
import { beginUpload, hasRoom, inspectUpload, keepUpload, MAX_REEL_BYTES, reelsRoot, removeFiles, removeStaleUploads, writeChunk } from "./reel-storage";

export const FEEDS = ["all", "following", "trending", "saved"] as const;
export type Feed = (typeof FEEDS)[number];

const PAGE = 20;
const MAX_DURATION_MS = 61_000;
const MAX_REELS = 200;
const MAX_REELS_PER_DAY = 20;
const REPORTS_TO_HIDE = 5;
const TRENDING_DAYS = 14;

const AUTHOR = { select: { id: true, waslId: true, profile: { select: { displayName: true, username: true, avatarUrl: true, verifiedAt: true } }, privacy: { select: { profileVisibility: true } } } } as const;
type AuthorRow = Prisma.UserGetPayload<typeof AUTHOR>;

const author = ({ waslId, profile, privacy }: AuthorRow) => {
  const hidden = privacy?.profileVisibility === "NOBODY";
  return { waslId, username: profile?.username ?? null, displayName: hidden ? null : (profile?.displayName ?? null), avatarUrl: hidden ? null : (profile?.avatarUrl ?? null), verified: !!profile?.verifiedAt };
};

@Injectable()
export class ReelsService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ReelsService.name);
  private cleanup?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService) {}

  onApplicationBootstrap() {
    this.cleanup = setInterval(() => { removeStaleUploads().catch((error) => this.logger.warn(`Upload cleanup failed: ${error}`)); }, 3_600_000);
  }

  onApplicationShutdown() { if (this.cleanup) clearInterval(this.cleanup); }

  /** Everything the viewer may see: no blocks in either direction, nothing they reported or that many people reported. */
  private visible(viewerId: string): Prisma.ReelWhereInput {
    return {
      OR: [{ userId: viewerId }, { hiddenAt: null, reports: { none: { userId: viewerId } } }],
      user: { blocksGiven: { none: { blockedId: viewerId } }, blocksReceived: { none: { blockerId: viewerId } } },
    };
  }

  private async find(viewerId: string, id: string) {
    const reel = await this.prisma.reel.findFirst({ where: { AND: [{ id }, this.visible(viewerId)] } });
    if (!reel) throw new NotFoundException("Reel not found.");
    return reel;
  }

  private async list(viewerId: string, where: Prisma.ReelWhereInput, page: number, orderBy: Prisma.ReelOrderByWithRelationInput[]) {
    const rows = await this.prisma.reel.findMany({
      where: { AND: [where, this.visible(viewerId)] },
      orderBy, skip: page * PAGE, take: PAGE + 1,
      include: {
        user: AUTHOR,
        likes: { where: { userId: viewerId }, select: { userId: true } },
        saves: { where: { userId: viewerId }, select: { userId: true } },
        _count: { select: { likes: true, comments: true, views: true } },
      },
    });
    const followed = new Set((await this.prisma.follow.findMany({ where: { followerId: viewerId, followedId: { in: rows.map((row) => row.userId) } }, select: { followedId: true } })).map((row) => row.followedId));
    return {
      hasMore: rows.length > PAGE,
      items: rows.slice(0, PAGE).map((row) => ({
        id: row.id, caption: row.caption, durationMs: row.durationMs, width: row.width, height: row.height, createdAt: row.createdAt,
        videoUrl: `/reels/${row.id}/video`, coverUrl: `/reels/${row.id}/cover`,
        likes: row._count.likes, comments: row._count.comments, views: row._count.views,
        liked: row.likes.length > 0, saved: row.saves.length > 0, mine: row.userId === viewerId, hidden: !!row.hiddenAt,
        author: { ...author(row.user), following: followed.has(row.userId) },
      })),
    };
  }

  feed(viewerId: string, feed: Feed, page: number) {
    const newest: Prisma.ReelOrderByWithRelationInput[] = [{ createdAt: "desc" }, { id: "desc" }];
    if (feed === "following") return this.list(viewerId, { user: { followers: { some: { followerId: viewerId } } } }, page, newest);
    if (feed === "saved") return this.list(viewerId, { saves: { some: { userId: viewerId } } }, page, newest);
    if (feed === "trending") {
      return this.list(viewerId, { createdAt: { gt: new Date(Date.now() - TRENDING_DAYS * 86_400_000) } }, page, [{ likes: { _count: "desc" } }, { views: { _count: "desc" } }, ...newest]);
    }
    return this.list(viewerId, {}, page, newest);
  }

  async of(viewerId: string, waslId: string, page: number) {
    const user = await this.person(viewerId, waslId);
    const [reels, reelCount, followers, following, mine] = await Promise.all([
      this.list(viewerId, { userId: user.id }, page, [{ createdAt: "desc" }, { id: "desc" }]),
      this.prisma.reel.count({ where: { AND: [{ userId: user.id }, this.visible(viewerId)] } }),
      this.prisma.follow.count({ where: { followedId: user.id } }),
      this.prisma.follow.count({ where: { followerId: user.id } }),
      this.prisma.follow.count({ where: { followerId: viewerId, followedId: user.id } }),
    ]);
    return { ...reels, stats: { reels: reelCount, followers, following, followedByMe: mine > 0 } };
  }

  private async person(viewerId: string, waslId: string) {
    const user = await this.prisma.user.findFirst({
      where: { waslId, blocksGiven: { none: { blockedId: viewerId } }, blocksReceived: { none: { blockerId: viewerId } } },
      select: { id: true },
    });
    if (!user) throw new NotFoundException("User not found.");
    return user;
  }

  async follow(viewerId: string, waslId: string, on: boolean) {
    const { id } = await this.person(viewerId, waslId);
    if (id === viewerId) throw new BadRequestException("You cannot follow yourself.");
    if (on) await this.prisma.follow.createMany({ data: { followerId: viewerId, followedId: id }, skipDuplicates: true });
    else await this.prisma.follow.deleteMany({ where: { followerId: viewerId, followedId: id } });
    return { following: on };
  }

  async begin(userId: string) {
    const [total, today] = await Promise.all([
      this.prisma.reel.count({ where: { userId } }),
      this.prisma.reel.count({ where: { userId, createdAt: { gt: new Date(Date.now() - 86_400_000) } } }),
    ]);
    if (total >= MAX_REELS || today >= MAX_REELS_PER_DAY) throw new BadRequestException("Too many reels.");
    if (!(await hasRoom())) throw new ServiceUnavailableException("Reel storage is full.");
    return { uploadId: await beginUpload(userId), maxBytes: MAX_REEL_BYTES };
  }

  async chunk(userId: string, uploadId: string, offset: number, data: Buffer) {
    if (!Number.isInteger(offset) || offset < 0 || !data.length) throw new BadRequestException("Invalid upload piece.");
    const result = await writeChunk(userId, uploadId, offset, data);
    if (!result) throw new NotFoundException("Upload not found.");
    if (!result.accepted) throw new ConflictException({ message: "Unexpected upload position.", received: result.received });
    return { received: result.received };
  }

  async publish(userId: string, input: { uploadId?: unknown; caption?: unknown; width?: unknown; height?: unknown }, cover?: { buffer?: Buffer }) {
    const caption = typeof input.caption === "string" ? input.caption.trim() : "";
    if (caption.length > 500) throw new BadRequestException("Reel text is too long.");
    const [width, height] = [Number(input.width), Number(input.height)];
    if (![width, height].every((side) => Number.isInteger(side) && side >= 16 && side <= 4096)) throw new BadRequestException("Invalid video size.");
    const picture = cover?.buffer && Buffer.isBuffer(cover.buffer) ? detectImage(cover.buffer) : null;
    if (!picture) throw new BadRequestException("Only JPEG, PNG and WebP images are supported.");
    const upload = typeof input.uploadId === "string" ? await inspectUpload(userId, input.uploadId) : null;
    if (!upload) throw new NotFoundException("Upload not found.");
    if (!upload.video) throw new BadRequestException("The video is damaged or incomplete.");
    if (upload.video.durationMs > MAX_DURATION_MS) throw new BadRequestException("The video is too long.");

    const coverKey = `${randomUUID()}.${picture.extension}`;
    await writeFile(join(reelsRoot(), coverKey), cover!.buffer!, { flag: "wx", mode: 0o640 });
    let videoKey: string | null = null;
    try {
      videoKey = await keepUpload(upload.path);
      const { id } = await this.prisma.reel.create({
        data: { userId, caption: caption || null, videoKey, coverKey, durationMs: upload.video.durationMs, width, height, size: upload.size },
        select: { id: true },
      });
      return { id };
    } catch (error) {
      await removeFiles(coverKey, ...(videoKey ? [videoKey] : []));
      throw error;
    }
  }

  async remove(userId: string, id: string) {
    const reel = await this.prisma.reel.findFirst({ where: { id, userId } });
    if (!reel) throw new NotFoundException("Reel not found.");
    await this.prisma.reel.delete({ where: { id } });
    await removeFiles(reel.videoKey, reel.coverKey);
    return { ok: true };
  }

  async file(viewerId: string, id: string, kind: "video" | "cover") {
    const reel = await this.find(viewerId, id);
    return kind === "video" ? reel.videoKey : reel.coverKey;
  }

  async like(viewerId: string, id: string, on: boolean) {
    await this.find(viewerId, id);
    if (on) await this.prisma.reelLike.createMany({ data: { reelId: id, userId: viewerId }, skipDuplicates: true });
    else await this.prisma.reelLike.deleteMany({ where: { reelId: id, userId: viewerId } });
    return { liked: on, likes: await this.prisma.reelLike.count({ where: { reelId: id } }) };
  }

  async save(viewerId: string, id: string, on: boolean) {
    await this.find(viewerId, id);
    if (on) await this.prisma.reelSave.createMany({ data: { reelId: id, userId: viewerId }, skipDuplicates: true });
    else await this.prisma.reelSave.deleteMany({ where: { reelId: id, userId: viewerId } });
    return { saved: on };
  }

  async seen(viewerId: string, id: string) {
    const reel = await this.find(viewerId, id);
    if (reel.userId !== viewerId) await this.prisma.reelView.createMany({ data: { reelId: id, userId: viewerId }, skipDuplicates: true });
    return { ok: true };
  }

  async report(viewerId: string, id: string, rawReason: unknown) {
    const reel = await this.find(viewerId, id);
    if (reel.userId === viewerId) throw new BadRequestException("You cannot report your own reel.");
    const reason = typeof rawReason === "string" && rawReason.trim() ? rawReason.trim().slice(0, 200) : "OTHER";
    await this.prisma.reelReport.createMany({ data: { reelId: id, userId: viewerId, reason }, skipDuplicates: true });
    if (!reel.hiddenAt && (await this.prisma.reelReport.count({ where: { reelId: id } })) >= REPORTS_TO_HIDE) {
      await this.prisma.reel.update({ where: { id }, data: { hiddenAt: new Date() } });
    }
    return { ok: true };
  }

  async comments(viewerId: string, id: string, page: number) {
    const reel = await this.find(viewerId, id);
    const rows = await this.prisma.reelComment.findMany({
      where: { reelId: id, user: { blocksGiven: { none: { blockedId: viewerId } }, blocksReceived: { none: { blockerId: viewerId } } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: page * PAGE, take: PAGE + 1, include: { user: AUTHOR },
    });
    return { hasMore: rows.length > PAGE, items: rows.slice(0, PAGE).map((row) => this.comment(row, viewerId, reel.userId)) };
  }

  async addComment(viewerId: string, id: string, rawBody: unknown) {
    const reel = await this.find(viewerId, id);
    const body = typeof rawBody === "string" ? rawBody.trim() : "";
    if (!body || body.length > 500) throw new BadRequestException("Invalid comment.");
    return this.comment(await this.prisma.reelComment.create({ data: { reelId: id, userId: viewerId, body }, include: { user: AUTHOR } }), viewerId, reel.userId);
  }

  async removeComment(viewerId: string, id: string, commentId: string) {
    const { count } = await this.prisma.reelComment.deleteMany({ where: { id: commentId, reelId: id, OR: [{ userId: viewerId }, { reel: { userId: viewerId } }] } });
    if (!count) throw new NotFoundException("Comment not found.");
    return { ok: true };
  }

  private comment(row: { id: string; body: string; createdAt: Date; userId: string; user: AuthorRow }, viewerId: string, ownerId: string) {
    return { id: row.id, body: row.body, createdAt: row.createdAt, canDelete: row.userId === viewerId || ownerId === viewerId, author: author(row.user) };
  }
}
