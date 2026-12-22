import { IsBoolean } from "class-validator";

export class ConversationPreferencesDto {
  @IsBoolean()
  favorite!: boolean;
}
