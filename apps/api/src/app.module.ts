import { Module } from "@nestjs/common";
import { AuthModule } from "./auth/auth.module";
import { HealthController } from "./health.controller";
import { PrismaModule } from "./prisma/prisma.module";
import { ProfileModule } from "./profile/profile.module";
import { SessionsModule } from "./sessions/sessions.module";

@Module({
  imports: [PrismaModule, AuthModule, ProfileModule, SessionsModule],
  controllers: [HealthController],
})
export class AppModule {}
