import { Transform } from "class-transformer";
import { ArrayMaxSize, IsArray, IsOptional, IsString, IsUrl, Matches, MaxLength, MinLength, ValidateIf } from "class-validator";
import { Username } from "../../common/username.decorator";
import { Trim } from "../../common/trim.decorator";

export class UpdateProfileDto {
  @IsOptional()
  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  displayName?: string;

  // Can be changed but not removed: other people find the account by it.
  @ValidateIf((_, value) => value !== undefined)
  @Username()
  username?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  bio?: string;

  /** Entered by the user and not verified. An empty value removes it. */
  @IsOptional()
  @Transform(({ value }) => (typeof value === "string" ? value.replace(/[\s()-]/g, "") : value))
  @Matches(/^(\+?[0-9]{7,15})?$/)
  phone?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @MaxLength(200, { each: true })
  @IsUrl({ protocols: ["https", "http"], require_protocol: true, disallow_auth: true }, { each: true })
  links?: string[];
}
