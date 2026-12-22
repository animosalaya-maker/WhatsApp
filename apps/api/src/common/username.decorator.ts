import { applyDecorators } from "@nestjs/common";
import { Transform } from "class-transformer";
import { IsNotIn, IsString, Matches } from "class-validator";

const RESERVED = ["admin", "administrator", "wasl", "wasl_official", "official", "support", "help", "security", "system", "root", "moderator"];

/** The public identifier. Always stored in lower case, so uniqueness ignores letter case. */
export const Username = () =>
  applyDecorators(
    Transform(({ value }) => (typeof value === "string" ? value.trim().replace(/^@/, "").toLowerCase() : value)),
    IsString(),
    Matches(/^[a-z0-9_]{3,24}$/),
    IsNotIn(RESERVED, { message: "This username is reserved." }),
  );
