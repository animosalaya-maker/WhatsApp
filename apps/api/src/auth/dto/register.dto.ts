import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { Trim } from "../../common/trim.decorator";

export class RegisterDto {
  @Trim()
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password!: string;

  @Trim()
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  displayName!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  deviceName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(24)
  deviceType?: string;
}
