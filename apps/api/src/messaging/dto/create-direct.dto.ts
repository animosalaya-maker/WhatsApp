import { IsString, Matches, ValidateIf } from "class-validator";
import { Username } from "../../common/username.decorator";

/** The other person, by username. The internal WASL ID is still accepted from older clients. */
export class CreateDirectDto {
  @ValidateIf((dto: CreateDirectDto) => dto.targetWaslId === undefined)
  @Username()
  username?: string;

  @ValidateIf((dto: CreateDirectDto) => dto.username === undefined)
  @IsString()
  @Matches(/^WASL-[A-F0-9]{12}$/)
  targetWaslId?: string;
}
