import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { AccountProvider, Prisma } from "@prisma/client";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { isReservedUsername } from "../common/reserved-usernames";
import { PrismaService } from "../prisma/prisma.service";
import { RegisterDto } from "./dto/register.dto";
import { LoginDto } from "./dto/login.dto";

const scryptAsync = promisify(scrypt);
const SESSION_DAYS = 30;
// Verified when the email is unknown, so response time does not reveal which emails are registered.
const UNKNOWN_ACCOUNT_HASH = `scrypt:${"0".repeat(32)}:${"0".repeat(128)}`;

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.account.findUnique({
      where: { provider_providerAccountId: { provider: AccountProvider.EMAIL, providerAccountId: email } },
    });
    if (existing) throw new ConflictException("An account with this email already exists.");

    if (dto.username && !(await this.isUsernameAvailable(dto.username))) throw new ConflictException("This username is already taken.");

    const passwordHash = await this.hashPassword(dto.password);
    const sessionToken = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);

    try {
      const user = await this.prisma.user.create({
        data: {
          waslId: this.createWaslId(),
          profile: { create: { displayName: dto.displayName.trim(), username: dto.username } },
          accounts: {
            create: {
              provider: AccountProvider.EMAIL,
              providerAccountId: email,
              passwordHash,
            },
          },
          sessions: {
            create: {
              deviceName: dto.deviceName,
              deviceType: dto.deviceType,
              refreshHash: this.hashToken(sessionToken),
              expiresAt,
            },
          },
        },
        select: {
          id: true,
          waslId: true,
          profile: { select: { displayName: true, username: true, avatarUrl: true, bio: true } },
        },
      });
      return { user, session: { token: sessionToken, expiresAt } };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        // Two people can submit the same name at once; the database constraint decides.
        const usernameTaken = JSON.stringify(error.meta?.target ?? "").includes("username");
        throw new ConflictException(usernameTaken ? "This username is already taken." : "This account identifier is already in use.");
      }
      throw error;
    }
  }

  async isUsernameAvailable(username: string) {
    if (isReservedUsername(username)) return false;
    return !(await this.prisma.profile.findUnique({ where: { username }, select: { id: true } }));
  }

  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();
    const account = await this.prisma.account.findUnique({
      where: { provider_providerAccountId: { provider: AccountProvider.EMAIL, providerAccountId: email } },
      include: { user: { include: { profile: true } } },
    });
    const passwordMatches = await this.verifyPassword(dto.password, account?.passwordHash ?? UNKNOWN_ACCOUNT_HASH);
    if (!account?.passwordHash || !passwordMatches) {
      throw new UnauthorizedException("Email or password is incorrect.");
    }

    const sessionToken = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
    await this.prisma.session.create({
      data: {
        userId: account.userId,
        deviceName: dto.deviceName,
        deviceType: dto.deviceType,
        refreshHash: this.hashToken(sessionToken),
        expiresAt,
      },
    });

    return {
      user: {
        id: account.user.id,
        waslId: account.user.waslId,
        profile: account.user.profile,
      },
      session: { token: sessionToken, expiresAt },
    };
  }

  private createWaslId() {
    return `WASL-${randomBytes(6).toString("hex").toUpperCase()}`;
  }

  private hashToken(token: string) {
    return createHash("sha256").update(token).digest("hex");
  }

  private async hashPassword(password: string) {
    const salt = randomBytes(16).toString("hex");
    const derived = (await scryptAsync(password, salt, 64)) as Buffer;
    return `scrypt:${salt}:${derived.toString("hex")}`;
  }

  private async verifyPassword(password: string, stored: string) {
    const [algorithm, salt, hash] = stored.split(":");
    if (algorithm !== "scrypt" || !salt || !hash) return false;
    const expected = Buffer.from(hash, "hex");
    const actual = (await scryptAsync(password, salt, expected.length)) as Buffer;
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }
}
