import { Body, Controller, Get, Patch, UseGuards, ConflictException, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { CurrentSession, WaslSession } from "../auth/current-session.decorator";
import { UpdateProfileDto } from "../auth/dto/update-profile.dto";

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
        profile: { select: { displayName: true, username: true, bio: true, avatarUrl: true, coverUrl: true } },
      },
    });
    if (!user) throw new NotFoundException("User not found.");
    return user;
  }

  @Patch("profile")
  async updateProfile(@CurrentSession() session: WaslSession, @Body() dto: UpdateProfileDto) {
    try {
      return await this.prisma.profile.update({
        where: { userId: session.userId },
        data: {
          ...(dto.displayName !== undefined ? { displayName: dto.displayName.trim() } : {}),
          ...(dto.username !== undefined ? { username: dto.username === null ? null : dto.username.toLowerCase() } : {}),
          ...(dto.bio !== undefined ? { bio: dto.bio } : {}),
          ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl } : {}),
          ...(dto.coverUrl !== undefined ? { coverUrl: dto.coverUrl } : {}),
        },
        select: { displayName: true, username: true, bio: true, avatarUrl: true, coverUrl: true },
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("This username is already taken.");
      }
      throw error;
    }
  }
}
