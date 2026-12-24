import { Transform } from "class-transformer";
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsOptional, IsString, Length } from "class-validator";

/** Seconds a chat stays silent; -1 means until it is turned on again. */
export const MUTE_SECONDS = [0, 28_800, 604_800, -1];
/** Off, one day, one week, 90 days. */
export const DISAPPEAR_SECONDS = [0, 86_400, 604_800, 7_776_000];

/** What one person sets for themselves in a chat. */
export class ConversationPreferencesDto {
  @IsOptional() @IsBoolean() favorite?: boolean;
  @IsOptional() @IsBoolean() pinned?: boolean;
  @IsOptional() @IsBoolean() archived?: boolean;
  @IsOptional() @IsBoolean() saveMedia?: boolean;
  @IsOptional() @IsIn(MUTE_SECONDS) muteSeconds?: number;
  @IsOptional() @IsArray() @ArrayMaxSize(10) @ArrayUnique() @IsString({ each: true }) @Length(1, 30, { each: true })
  @Transform(({ value }) => (Array.isArray(value) ? value.map((item) => (typeof item === "string" ? item.trim() : item)) : value))
  lists?: string[];
}

/** What applies to both people in a chat. */
export class ConversationRulesDto {
  @IsOptional() @IsIn(DISAPPEAR_SECONDS) disappearSeconds?: number;
  @IsOptional() @IsBoolean() restricted?: boolean;
}
