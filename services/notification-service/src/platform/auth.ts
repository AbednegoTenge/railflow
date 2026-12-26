import { CanActivate, ExecutionContext, Injectable, SetMetadata, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppError } from './errors';

export type Role = 'PASSENGER' | 'STAFF' | 'ADMIN';

export interface CurrentUserInfo {
  id: string;
  role: Role;
  email?: string;
  name?: string;
}

const ROLES_KEY = 'roles';

/** Restricts a route to the given roles. The gateway has already verified the JWT. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

export function userFromRequest(req: Request): CurrentUserInfo | undefined {
  const id = req.header('x-user-id');
  const role = req.header('x-user-role') as Role | undefined;
  if (!id || !role) return undefined;
  return {
    id,
    role,
    email: req.header('x-user-email') ?? undefined,
    name: req.header('x-user-name') ? decodeURIComponent(req.header('x-user-name')!) : undefined,
  };
}

export const CurrentUser = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const user = userFromRequest(ctx.switchToHttp().getRequest<Request>());
  if (!user) throw new AppError(401, 'UNAUTHORIZED', 'Sign in required');
  return user;
});

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(ctx: ExecutionContext): boolean {
    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (!roles || roles.length === 0) return true;
    const user = userFromRequest(ctx.switchToHttp().getRequest<Request>());
    if (!user) throw new AppError(401, 'UNAUTHORIZED', 'Sign in required');
    if (!roles.includes(user.role)) throw new AppError(403, 'FORBIDDEN', 'You are not allowed to do this');
    return true;
  }
}
