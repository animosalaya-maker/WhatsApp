import { applyDecorators } from "@nestjs/common";
import { Transform } from "class-transformer";
import { IsString, Matches } from "class-validator";

/** The public identifier. Always stored in lower case, so uniqueness ignores letter case. */
export const Username = () =>
  applyDecorators(
    Transform(({ value }) => (typeof value === "string" ? value.trim().replace(/^@/, "").toLowerCase() : value)),
    IsString(),
    Matches(/^[a-z0-9_]{5,24}$/),
  );
