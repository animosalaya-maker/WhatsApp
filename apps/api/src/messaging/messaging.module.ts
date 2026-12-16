import { Module } from "@nestjs/common";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { MessagingController } from "./messaging.controller";

@Module({
  controllers: [MessagingController],
  providers: [SessionAuthGuard],
})
export class MessagingModule {}
