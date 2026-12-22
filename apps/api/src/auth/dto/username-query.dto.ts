import { Username } from "../../common/username.decorator";

export class UsernameQueryDto {
  @Username()
  username!: string;
}
