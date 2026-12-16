import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { createHash } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";

@Injectable()
export class SessionAuthGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest();
    const header = request.headers?.authorization as string | undefined;
    const [scheme, token] = header?.split(" ") ?? [];
    if (scheme !== "Bearer" || !token) throw new UnauthorizedException("A valid bearer session is required.");

    const refreshHash = createHash("sha256").update(token).digest("hex");
    const session = await this.prisma.session.findFirst({
      where: { refreshHash, status: "ACTIVE", expiresAt: { gt: new Date() } },
      select: { id: true, userId: true },
    });
    if (!session) throw new UnauthorizedException("Session is invalid or expired.");

    await this.prisma.session.update({
      where: { id: session.id },
      data: { lastSeenAt: new Date() },
    });
    request.waslSession = session;
    return true;
  }
}
