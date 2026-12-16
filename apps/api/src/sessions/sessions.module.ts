import { Module } from "@nestjs/common";
import { SessionsController } from "./sessions.controller";
import { SessionAuthGuard } from "../auth/session-auth.guard";

@Module({
  controllers: [SessionsController],
  providers: [SessionAuthGuard],
})
export class SessionsModule {}
