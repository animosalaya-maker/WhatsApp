import { IsOptional, IsString, MaxLength, MinLength, ValidateIf } from "class-validator";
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
}
