import { Module } from "@nestjs/common";
import { ProfileController } from "./profile.controller";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { SafetyController } from "./safety.controller";

@Module({
  controllers: [ProfileController, SafetyController],
  providers: [SessionAuthGuard],
})
export class ProfileModule {}
