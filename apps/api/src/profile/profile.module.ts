import { Module } from "@nestjs/common";
import { ProfileController } from "./profile.controller";
import { SessionAuthGuard } from "../auth/session-auth.guard";

@Module({
  controllers: [ProfileController],
  providers: [SessionAuthGuard],
})
export class ProfileModule {}
