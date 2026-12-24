import { Module } from "@nestjs/common";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { MessagingController } from "./messaging.controller";
import { LibraryService } from "./library.service";
import { MessagingGateway } from "./messaging.gateway";

@Module({
  controllers: [MessagingController],
  providers: [SessionAuthGuard, MessagingGateway, LibraryService],
  exports: [MessagingGateway],
})
export class MessagingModule {}
