import { Module } from '@nestjs/common';
import { HealthController } from './platform/health';

@Module({ controllers: [HealthController] })
export class AppModule {}
