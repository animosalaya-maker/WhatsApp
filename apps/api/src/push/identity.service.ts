import { Injectable, Logger } from "@nestjs/common";
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, KeyObject, sign } from "node:crypto";
import { PrismaService } from "../prisma/prisma.service";

/** Public names of the Firebase project; none of them is a secret. */
const PROJECT = "wasl-messenger-29084";
const ANDROID_APP = "1:336424970147:android:e739fec817a5fe7fd35c16";
const PROVIDER = "iam.googleapis.com/projects/336424970147/locations/global/workloadIdentityPools/wasl-server/providers/wasl-api";
const ACCOUNT = `wasl-push@${PROJECT}.iam.gserviceaccount.com`;
const SCOPES = ["https://www.googleapis.com/auth/firebase.messaging", "https://www.googleapis.com/auth/firebase.readonly"];

const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");

/**
 * This server's own identity. Google trusts tokens signed by it and answers with access that lasts an hour,
 * so there is no Google key to store, copy or leak. The signing key is made here and never leaves the database.
 */
@Injectable()
export class IdentityService {
  private readonly logger = new Logger(IdentityService.name);
  private key?: Promise<{ id: string; privateKey: KeyObject }>;
  private access?: { token: string; until: number };
  private asking?: Promise<string>;
  private client?: Promise<{ projectId: string; applicationId: string; senderId: string; apiKey: string }>;

  constructor(private readonly prisma: PrismaService) {}

  readonly project = PROJECT;
  get issuer() { return (process.env.PUSH_ISSUER ?? "").trim().replace(/\/$/, ""); }
  get enabled() { return !!this.issuer; }

  discovery() {
    return { issuer: this.issuer, jwks_uri: `${this.issuer}/jwks`, response_types_supported: ["id_token"], subject_types_supported: ["public"], id_token_signing_alg_values_supported: ["RS256"] };
  }

  async jwks() {
    const { id, privateKey } = await this.signingKey();
    return { keys: [{ ...createPublicKey(privateKey).export({ format: "jwk" }), kid: id, use: "sig", alg: "RS256" }] };
  }

  /** What a phone needs to register for notifications. Google puts the same values inside every Android app. */
  clientConfig() {
    this.client ??= this.loadClient().catch((error) => { this.client = undefined; throw error; });
    return this.client;
  }

  async accessToken(): Promise<string> {
    if (this.access && this.access.until > Date.now()) return this.access.token;
    this.asking ??= this.exchange().finally(() => { this.asking = undefined; });
    return this.asking;
  }

  private async loadClient() {
    const file = await this.request(`https://firebase.googleapis.com/v1beta1/projects/${PROJECT}/androidApps/${ANDROID_APP}/config`, { headers: { Authorization: `Bearer ${await this.accessToken()}` } });
    const content = JSON.parse(Buffer.from(file.configFileContents, "base64").toString("utf8"));
    const app = content.client.find((item: any) => item.client_info.mobilesdk_app_id === ANDROID_APP);
    return { projectId: PROJECT, applicationId: ANDROID_APP, senderId: content.project_info.project_number as string, apiKey: app.api_key[0].current_key as string };
  }

  private async exchange() {
    const now = Math.floor(Date.now() / 1000);
    const { id, privateKey } = await this.signingKey();
    const unsigned = `${encode({ alg: "RS256", typ: "JWT", kid: id })}.${encode({ iss: this.issuer, sub: "wasl-api", aud: `https://${PROVIDER}`, iat: now, exp: now + 600 })}`;
    const subjectToken = `${unsigned}.${sign("RSA-SHA256", Buffer.from(unsigned), privateKey).toString("base64url")}`;
    const federated = await this.request("https://sts.googleapis.com/v1/token", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grantType: "urn:ietf:params:oauth:grant-type:token-exchange", audience: `//${PROVIDER}`, scope: "https://www.googleapis.com/auth/cloud-platform",
        requestedTokenType: "urn:ietf:params:oauth:token-type:access_token", subjectTokenType: "urn:ietf:params:oauth:token-type:jwt", subjectToken,
      }),
    });
    const access = await this.request(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${ACCOUNT}:generateAccessToken`, {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${federated.access_token}` }, body: JSON.stringify({ scope: SCOPES, lifetime: "3600s" }),
    });
    this.access = { token: access.accessToken, until: new Date(access.expireTime).getTime() - 300_000 };
    return this.access.token;
  }

  private async request(url: string, init: RequestInit): Promise<any> {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) });
    const body: any = await response.json().catch(() => ({}));
    // Google's explanation names what is missing; tokens are never part of it.
    if (!response.ok) throw new Error(`${new URL(url).host} answered ${response.status}: ${body.error_description ?? body.error?.message ?? ""}`.slice(0, 300));
    return body;
  }

  private signingKey() {
    this.key ??= this.loadKey().catch((error) => { this.key = undefined; throw error; });
    return this.key;
  }

  private async loadKey() {
    let row = await this.prisma.serverIdentity.findUnique({ where: { id: "push" } });
    if (!row) {
      const pair = generateKeyPairSync("rsa", { modulusLength: 2048 });
      row = await this.prisma.serverIdentity.upsert({ where: { id: "push" }, create: { id: "push", privateKey: pair.privateKey.export({ type: "pkcs8", format: "pem" }) as string }, update: {} });
      this.logger.log("Created this server's identity for notifications");
    }
    const privateKey = createPrivateKey(row!.privateKey);
    const id = createHash("sha256").update(createPublicKey(privateKey).export({ type: "spki", format: "der" })).digest("hex").slice(0, 16);
    return { id, privateKey };
  }
}
