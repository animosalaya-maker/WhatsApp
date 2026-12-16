import { createParamDecorator, ExecutionContext } from "@nestjs/common";

export interface WaslSession {
  id: string;
  userId: string;
}

export const CurrentSession = createParamDecorator(
  (_data: unknown, context: ExecutionContext): WaslSession => {
    return context.switchToHttp().getRequest().waslSession as WaslSession;
  },
);
