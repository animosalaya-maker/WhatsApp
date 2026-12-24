import { Module } from "@nestjs/common";
import { ProfileController } from "./profile.controller";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { ProfileMediaController } from "./profile-media.controller";
import { SafetyController } from "./safety.controller";

@Module({
  controllers: [ProfileController, ProfileMediaController, SafetyController],
  providers: [SessionAuthGuard],
})
export class ProfileModule {}
