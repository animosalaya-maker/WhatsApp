import { Injectable, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { OAuth2Client } from "google-auth-library";

export type GoogleIdentity = { subject: string; email: string; name: string };

/** Accepts only ID tokens that Google signed for this app (GOOGLE_CLIENT_ID) and a verified email. */
@Injectable()
export class GoogleVerifier {
  private readonly client = new OAuth2Client();

  async verify(idToken: string): Promise<GoogleIdentity> {
    const audience = process.env.GOOGLE_CLIENT_ID?.trim();
    if (!audience) throw new ServiceUnavailableException("Google sign-in is not configured.");
    const payload = await this.client.verifyIdToken({ idToken, audience }).then((ticket) => ticket.getPayload(), () => undefined);
    if (!payload?.sub || !payload.email || !payload.email_verified) throw new UnauthorizedException("Google sign-in failed.");
    return { subject: payload.sub, email: payload.email.toLowerCase(), name: payload.name?.trim() ?? "" };
  }
}
