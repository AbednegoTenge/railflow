import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RolesGuard } from './platform/auth';
import { HealthController } from './platform/health';
import { InternalTripsController, RoutesController, StationsController, TrainsController, TripsController } from './catalog.controller';

@Module({
  controllers: [HealthController, StationsController, RoutesController, TrainsController, TripsController, InternalTripsController],
  providers: [{ provide: APP_GUARD, useClass: RolesGuard }],
})
export class AppModule {}
