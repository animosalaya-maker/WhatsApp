import { BadRequestException, Body, Controller, Get, Global, Header, Logger, Module, NotFoundException, Post, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { CurrentSession, WaslSession } from "../auth/current-session.decorator";
import { SessionAuthGuard } from "../auth/session-auth.guard";
import { IdentityService } from "./identity.service";
import { PushService } from "./push.service";

/** Read by Google to check who signed a token. Contains only the public half of the key. */
@Controller("identity")
class IdentityController {
  constructor(private readonly identity: IdentityService) {}

  @Get(".well-known/openid-configuration")
  @Header("Cache-Control", "public, max-age=300")
  discovery() { this.check(); return this.identity.discovery(); }

  @Get("jwks")
  @Header("Cache-Control", "public, max-age=300")
  jwks() { this.check(); return this.identity.jwks(); }

  private check() { if (!this.identity.enabled) throw new NotFoundException(); }
}

@Controller("push")
@UseGuards(SessionAuthGuard)
class PushController {
  private readonly logger = new Logger(PushController.name);
  constructor(private readonly push: PushService, private readonly identity: IdentityService) {}

  @Get("config")
  async config() {
    if (!this.identity.enabled) throw new NotFoundException("Notifications are not set up.");
    try { return await this.identity.clientConfig(); } catch (error) {
      this.logger.warn(`No notification settings: ${error instanceof Error ? error.message : error}`);
      throw new ServiceUnavailableException("Notifications are not available now.");
    }
  }

  @Post("token")
  register(@CurrentSession() session: WaslSession, @Body() body: { token?: unknown }) {
    const token = body?.token;
    if (typeof token !== "string" || !/^[\w:.-]{20,1024}$/.test(token)) throw new BadRequestException("Invalid notification token.");
    return this.push.register(session.id, token);
  }
}

@Global()
@Module({ controllers: [IdentityController, PushController], providers: [SessionAuthGuard, IdentityService, PushService], exports: [PushService] })
export class PushModule {}
