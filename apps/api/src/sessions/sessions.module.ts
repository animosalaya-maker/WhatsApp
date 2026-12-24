import { Module } from "@nestjs/common";
import { SessionsController } from "./sessions.controller";
import { SessionAuthGuard } from "../auth/session-auth.guard";

import { MessagingModule } from "../messaging/messaging.module";

@Module({
  imports: [MessagingModule],
  controllers: [SessionsController],
  providers: [SessionAuthGuard],
})
export class SessionsModule {}
