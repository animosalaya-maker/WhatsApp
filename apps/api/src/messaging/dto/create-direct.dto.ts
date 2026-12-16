import { IsString, Matches } from "class-validator";

export class CreateDirectDto {
  @IsString()
  @Matches(/^WASL-[A-F0-9]{12}$/)
  targetWaslId!: string;
}
