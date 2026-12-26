import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RolesGuard } from './platform/auth';
import { HealthController } from './platform/health';
import { AuthController, InternalUsersController, JwksController, UsersController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({
  controllers: [HealthController, JwksController, AuthController, UsersController, InternalUsersController],
  providers: [AuthService, { provide: APP_GUARD, useClass: RolesGuard }],
})
export class AppModule {}
