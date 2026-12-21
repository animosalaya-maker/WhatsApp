import { IsString, MaxLength, MinLength } from "class-validator";
import { Trim } from "../../common/trim.decorator";

export class EditMessageDto {
  @Trim()
  @IsString()
  @MinLength(1)
  @MaxLength(10000)
  body!: string;
}
