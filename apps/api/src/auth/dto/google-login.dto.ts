import { IsOptional, IsString, MaxLength, MinLength } from "class-validator";

export class GoogleLoginDto {
  @IsString()
  @MinLength(20)
  @MaxLength(4096)
  idToken!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  deviceName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(24)
  deviceType?: string;
}
