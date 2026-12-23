import { Body, Controller, Delete, Get, Module, Param, Post, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { Throttle } from "@nestjs/throttler";
import { CurrentSession, WaslSession } from "../auth/current-session.decorator";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { MessagingModule } from "../messaging/messaging.module";
import { PeopleService } from "./people.service";

@Controller("people")
@UseGuards(SessionAuthGuard)
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @Get(":waslId")
  view(@CurrentSession() session: WaslSession, @Param("waslId") waslId: string) {
    return this.people.view(session.userId, waslId);
  }
}

@Controller("statuses")
@UseGuards(SessionAuthGuard)
export class StatusesController {
  constructor(private readonly people: PeopleService) {}

  @Get()
  feed(@CurrentSession() session: WaslSession) {
    return this.people.feed(session.userId);
  }

  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: 8 * 1024 * 1024, files: 1 } }))
  post(@CurrentSession() session: WaslSession, @Body("body") body?: string, @UploadedFile() file?: any) {
    return this.people.post(session.userId, body, file);
  }

  @Delete(":id")
  remove(@CurrentSession() session: WaslSession, @Param("id") id: string) {
    return this.people.remove(session.userId, id);
  }
}

@Module({
  imports: [MessagingModule],
  controllers: [PeopleController, StatusesController],
  providers: [SessionAuthGuard, PeopleService],
})
export class PeopleModule {}
