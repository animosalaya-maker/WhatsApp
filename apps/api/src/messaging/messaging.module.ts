import { Module } from "@nestjs/common";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { MessagingController } from "./messaging.controller";
import { MessagingGateway } from "./messaging.gateway";

@Module({
  controllers: [MessagingController],
  providers: [SessionAuthGuard, MessagingGateway],
})
export class MessagingModule {}
