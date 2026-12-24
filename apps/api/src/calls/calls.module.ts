import { Module } from "@nestjs/common";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { MessagingModule } from "../messaging/messaging.module";
import { CallNoticeController, CallsController, CallsGateway } from "./calls.gateway";
import { CallsService } from "./calls.service";

@Module({
  imports: [MessagingModule],
  controllers: [CallsController, CallNoticeController],
  providers: [SessionAuthGuard, CallsService, CallsGateway],
})
export class CallsModule {}
