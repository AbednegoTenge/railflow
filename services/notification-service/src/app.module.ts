import { Module, OnApplicationShutdown } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RolesGuard } from './platform/auth';
import { subscribe } from './platform/events';
import { HealthController } from './platform/health';
import { NotificationsController } from './notifications.controller';
import { NotifierService } from './notifier.service';

const EVENTS = [
  'user.registered',
  'ticket.issued',
  'payment.failed',
  'payment.refunded',
  'booking.expired',
  'booking.cancelled',
  'trip.delayed',
];

@Module({
  controllers: [HealthController, NotificationsController],
  providers: [NotifierService, { provide: APP_GUARD, useClass: RolesGuard }],
})
export class AppModule implements OnApplicationShutdown {
  constructor(private readonly notifier: NotifierService) {
    subscribe('notification-service.emails', EVENTS, (event) => this.notifier.handle(event));
  }

  onApplicationShutdown() {
    this.notifier.close();
  }
}
