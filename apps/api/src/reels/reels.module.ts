import { Body, Controller, Delete, Get, Module, Param, PayloadTooLargeException, Post, Put, Query, Req, Res, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { SkipThrottle, Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { CurrentSession, WaslSession } from "../auth/current-session.decorator";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { MAX_CHUNK_BYTES, reelsRoot } from "./reel-storage";
import { Feed, FEEDS, ReelsService } from "./reels.service";

const pageOf = (value?: string) => { const page = Number(value ?? 0); return Number.isInteger(page) && page >= 0 && page <= 500 ? page : 0; };

async function readBody(request: Request) {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of request) {
    size += part.length;
    if (size > MAX_CHUNK_BYTES) throw new PayloadTooLargeException();
    parts.push(part);
  }
  return Buffer.concat(parts);
}

@Controller("reels")
@UseGuards(SessionAuthGuard)
export class ReelsController {
  constructor(private readonly reels: ReelsService) {}

  @Get()
  feed(@CurrentSession() session: WaslSession, @Query("feed") feed?: string, @Query("page") page?: string) {
    return this.reels.feed(session.userId, FEEDS.includes(feed as Feed) ? (feed as Feed) : "all", pageOf(page));
  }

  @Get("by/:waslId")
  by(@CurrentSession() session: WaslSession, @Param("waslId") waslId: string, @Query("page") page?: string) {
    return this.reels.of(session.userId, waslId, pageOf(page));
  }

  /** Videos arrive in pieces, so a weak connection only repeats the last piece. */
  @Post("uploads")
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  begin(@CurrentSession() session: WaslSession) {
    return this.reels.begin(session.userId);
  }

  @Put("uploads/:id")
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  async chunk(@CurrentSession() session: WaslSession, @Param("id") id: string, @Query("offset") offset: string, @Req() request: Request) {
    return this.reels.chunk(session.userId, id, Number(offset), await readBody(request));
  }

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor("cover", { limits: { fileSize: 3 * 1024 * 1024, files: 1 } }))
  publish(@CurrentSession() session: WaslSession, @Body("uploadId") uploadId?: string, @Body("caption") caption?: string, @Body("width") width?: string, @Body("height") height?: string, @UploadedFile() cover?: any) {
    return this.reels.publish(session.userId, { uploadId, caption, width, height }, cover);
  }

  @Delete(":id")
  remove(@CurrentSession() session: WaslSession, @Param("id") id: string) {
    return this.reels.remove(session.userId, id);
  }

  @Get(":id/video")
  @SkipThrottle()
  async video(@CurrentSession() session: WaslSession, @Param("id") id: string, @Res() response: Response) {
    this.send(response, await this.reels.file(session.userId, id, "video"));
  }

  @Get(":id/cover")
  @SkipThrottle()
  async cover(@CurrentSession() session: WaslSession, @Param("id") id: string, @Res() response: Response) {
    this.send(response, await this.reels.file(session.userId, id, "cover"));
  }

  /** Express answers byte ranges, which players need to start before the whole file has arrived. */
  private send(response: Response, key: string) {
    response.sendFile(key, { root: reelsRoot(), cacheControl: false, headers: { "Cache-Control": "private, max-age=86400" } }, (error) => {
      if (error && !response.headersSent) response.status(404).json({ statusCode: 404, message: "Reel not found." });
    });
  }

  @Put(":id/like")
  like(@CurrentSession() session: WaslSession, @Param("id") id: string) { return this.reels.like(session.userId, id, true); }

  @Delete(":id/like")
  unlike(@CurrentSession() session: WaslSession, @Param("id") id: string) { return this.reels.like(session.userId, id, false); }

  @Put(":id/save")
  save(@CurrentSession() session: WaslSession, @Param("id") id: string) { return this.reels.save(session.userId, id, true); }

  @Delete(":id/save")
  unsave(@CurrentSession() session: WaslSession, @Param("id") id: string) { return this.reels.save(session.userId, id, false); }

  @Post(":id/view")
  seen(@CurrentSession() session: WaslSession, @Param("id") id: string) { return this.reels.seen(session.userId, id); }

  @Post(":id/report")
  report(@CurrentSession() session: WaslSession, @Param("id") id: string, @Body("reason") reason?: string) { return this.reels.report(session.userId, id, reason); }

  @Get(":id/comments")
  comments(@CurrentSession() session: WaslSession, @Param("id") id: string, @Query("page") page?: string) { return this.reels.comments(session.userId, id, pageOf(page)); }

  @Post(":id/comments")
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  addComment(@CurrentSession() session: WaslSession, @Param("id") id: string, @Body("body") body?: string) { return this.reels.addComment(session.userId, id, body); }

  @Delete(":id/comments/:commentId")
  removeComment(@CurrentSession() session: WaslSession, @Param("id") id: string, @Param("commentId") commentId: string) { return this.reels.removeComment(session.userId, id, commentId); }
}

@Controller("people/:waslId/follow")
@UseGuards(SessionAuthGuard)
export class FollowController {
  constructor(private readonly reels: ReelsService) {}

  @Put()
  follow(@CurrentSession() session: WaslSession, @Param("waslId") waslId: string) { return this.reels.follow(session.userId, waslId, true); }

  @Delete()
  unfollow(@CurrentSession() session: WaslSession, @Param("waslId") waslId: string) { return this.reels.follow(session.userId, waslId, false); }
}

@Module({ controllers: [ReelsController, FollowController], providers: [SessionAuthGuard, ReelsService] })
export class ReelsModule {}
