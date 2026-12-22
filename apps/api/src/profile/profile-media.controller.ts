import { Controller, Get, Header, NotFoundException, Param, StreamableFile, UseGuards } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { SessionAuthGuard } from "../auth/session-auth.guard";

const TYPES: Record<string, string> = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

export const profileMediaRoot = () => join(process.env.MEDIA_STORAGE_DIR || "/var/lib/wasl/media", "profile");

/** Profile pictures: signed-in users only, under random names that change with every upload. */
@Controller("media/profile")
@UseGuards(SessionAuthGuard)
@SkipThrottle()
export class ProfileMediaController {
  @Get(":key")
  @Header("Cache-Control", "private, max-age=31536000, immutable")
  async read(@Param("key") key: string) {
    const match = /^[0-9a-f-]{36}\.(jpg|png|webp)$/.exec(key);
    if (!match) throw new NotFoundException("Image not found.");
    const data = await readFile(join(profileMediaRoot(), key)).catch(() => null);
    if (!data) throw new NotFoundException("Image not found.");
    return new StreamableFile(data, { type: TYPES[match[1]] });
  }
}
