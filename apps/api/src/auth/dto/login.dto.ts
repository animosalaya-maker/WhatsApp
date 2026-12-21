import { IsEmail, IsOptional, IsString, MaxLength, MinLength } from "class-validator";
import { Trim } from "../../common/trim.decorator";

export class LoginDto {
  @Trim()
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  deviceName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(24)
  deviceType?: string;
}
