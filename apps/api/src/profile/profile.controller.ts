import { BadRequestException, Body, Controller, Get, Param, Patch, Post, UploadedFile, UseGuards, UseInterceptors, ConflictException, NotFoundException } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { isReservedUsername } from "../common/reserved-usernames";
import { detectImage } from "../common/file-type";
import { isOwner } from "../config";
import { profileMediaRoot } from "./profile-media.controller";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { CurrentSession, WaslSession } from "../auth/current-session.decorator";
import { UpdateProfileDto } from "../auth/dto/update-profile.dto";

const PROFILE_FIELDS = { displayName: true, username: true, bio: true, avatarUrl: true, coverUrl: true, phone: true, links: true, verifiedAt: true } as const;

@Controller("me")
@UseGuards(SessionAuthGuard)
export class ProfileController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async getMe(@CurrentSession() session: WaslSession) {
    const user = await this.prisma.user.findUnique({
      where: { id: session.userId },
      select: {
        id: true,
        waslId: true,
        createdAt: true,
        profile: { select: PROFILE_FIELDS },
      },
    });
    if (!user) throw new NotFoundException("User not found.");
    return { ...user, owner: isOwner(user.waslId) };
  }

  @Post("images/:kind")
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: 5 * 1024 * 1024, files: 1 } }))
  async uploadImage(@CurrentSession() session: WaslSession, @Param("kind") kind: string, @UploadedFile() file?: any) {
    if (kind !== "avatar" && kind !== "cover") throw new NotFoundException("Unknown image kind.");
    const column = kind === "avatar" ? "avatarUrl" : "coverUrl";
    const detected = Buffer.isBuffer(file?.buffer) ? detectImage(file.buffer) : null;
    if (!detected) throw new BadRequestException("Only JPEG, PNG and WebP images are supported.");
    const root = profileMediaRoot();
    const key = `${randomUUID()}.${detected.extension}`;
    await mkdir(root, { recursive: true, mode: 0o750 });
    await writeFile(join(root, key), file.buffer, { flag: "wx", mode: 0o640 });
    const previous = await this.prisma.profile.findUnique({ where: { userId: session.userId }, select: { avatarUrl: true, coverUrl: true } });
    try {
      const profile = await this.prisma.profile.update({
        where: { userId: session.userId },
        data: { [column]: `/media/profile/${key}` },
        select: PROFILE_FIELDS,
      });
      const old = previous?.[column];
      if (old?.startsWith("/media/profile/")) await unlink(join(root, basename(old))).catch(() => undefined);
      return profile;
    } catch (error) {
      await unlink(join(root, key)).catch(() => undefined);
      throw error;
    }
  }

  @Patch("profile")
  async updateProfile(@CurrentSession() session: WaslSession, @Body() dto: UpdateProfileDto) {
    if (dto.username && isReservedUsername(dto.username)) {
      const current = await this.prisma.profile.findUnique({ where: { userId: session.userId }, select: { username: true } });
      // Someone who already has the name can still edit the rest of the profile.
      if (current?.username !== dto.username) throw new ConflictException("This username is already taken.");
    }
    try {
      return await this.prisma.profile.update({
        where: { userId: session.userId },
        data: {
          ...(dto.displayName !== undefined ? { displayName: dto.displayName.trim() } : {}),
          ...(dto.username !== undefined ? { username: dto.username } : {}),
          ...(dto.bio !== undefined ? { bio: dto.bio } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone || null } : {}),
          ...(dto.links !== undefined ? { links: [...new Set(dto.links)] } : {}),
        },
        select: PROFILE_FIELDS,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("This username is already taken.");
      }
      throw error;
    }
  }
}
