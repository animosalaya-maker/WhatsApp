import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { AccountModule } from "./account/account.module";
import { AuthModule } from "./auth/auth.module";
import { HealthController } from "./health.controller";
import { PrismaModule } from "./prisma/prisma.module";
import { ProfileModule } from "./profile/profile.module";
import { SessionsModule } from "./sessions/sessions.module";
import { MessagingModule } from "./messaging/messaging.module";
import { CallsModule } from "./calls/calls.module";
import { PeopleModule } from "./people/people.module";
import { PushModule } from "./push/push.module";
import { ReelsModule } from "./reels/reels.module";

@Module({
  imports: [
    ThrottlerModule.forRoot([{ name: "default", ttl: 60_000, limit: 120 }]),
    PrismaModule,
    PushModule,
    AuthModule,
    AccountModule,
    ProfileModule,
    SessionsModule,
    MessagingModule,
    CallsModule,
    PeopleModule,
    ReelsModule,
  ],
  controllers: [HealthController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
