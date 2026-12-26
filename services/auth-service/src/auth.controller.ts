import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, CurrentUserInfo, Roles } from './platform/auth';
import { notFound } from './platform/errors';
import { AuthService } from './auth.service';
import { jwks } from './keys';
import { findById, listUsers, toPublic } from './users.repo';

const password = z.string().min(8, 'Password must be at least 8 characters').max(128);

const RegisterSchema = z.object({
  email: z.email(),
  password,
  fullName: z.string().trim().min(2).max(120),
  phone: z.string().trim().max(30).optional(),
});
const LoginSchema = z.object({ email: z.email(), password: z.string().min(1) });
const RefreshSchema = z.object({ refreshToken: z.string().min(20) });
const CreateUserSchema = RegisterSchema.extend({ role: z.enum(['PASSENGER', 'STAFF', 'ADMIN']) });

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('register')
  register(@Body() body: unknown) {
    return this.auth.register(RegisterSchema.parse(body));
  }

  @Post('login')
  @HttpCode(200)
  login(@Body() body: unknown) {
    const { email, password } = LoginSchema.parse(body);
    return this.auth.login(email, password);
  }

  @Post('refresh')
  @HttpCode(200)
  refresh(@Body() body: unknown) {
    return this.auth.refresh(RefreshSchema.parse(body).refreshToken);
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Body() body: unknown) {
    await this.auth.logout(RefreshSchema.parse(body).refreshToken);
  }

  @Get('me')
  async me(@CurrentUser() current: CurrentUserInfo) {
    const user = await findById(current.id);
    if (!user) throw notFound('User');
    return toPublic(user);
  }
}

@Controller('users')
@Roles('ADMIN')
export class UsersController {
  constructor(private readonly auth: AuthService) {}

  @Get()
  async list(@Query('role') role?: string, @Query('limit') limit = '50', @Query('offset') offset = '0') {
    const rows = await listUsers(role, Math.min(Number(limit) || 50, 200), Number(offset) || 0);
    return rows.map(toPublic);
  }

  @Post()
  create(@Body() body: unknown) {
    return this.auth.createUser(CreateUserSchema.parse(body));
  }
}

/** Service-to-service lookups (protected by the internal token, not exposed by the gateway). */
@Controller('internal/users')
export class InternalUsersController {
  @Get(':id')
  async get(@Param('id') id: string) {
    const user = await findById(id);
    if (!user) throw notFound('User');
    return toPublic(user);
  }
}

@Controller('.well-known')
export class JwksController {
  @Get('jwks.json')
  jwks() {
    return jwks;
  }
}
