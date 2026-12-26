import { Module, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RolesGuard } from './platform/auth';
import { envInt } from './platform/config';
import { subscribe } from './platform/events';
import { HealthController } from './platform/health';
import { logger } from './platform/logger';
import { AvailabilityController, BookingsController, HoldsController, InternalBookingsController } from './bookings.controller';
import { BookingsService } from './bookings.service';

@Module({
  controllers: [HealthController, AvailabilityController, HoldsController, BookingsController, InternalBookingsController],
  providers: [BookingsService, { provide: APP_GUARD, useClass: RolesGuard }],
})
export class AppModule implements OnApplicationBootstrap, OnApplicationShutdown {
  private timer?: NodeJS.Timeout;

  constructor(private readonly bookings: BookingsService) {
    subscribe('booking-service.payments', ['payment.succeeded', 'payment.failed'], async (event, c) => {
      if (event.type === 'payment.succeeded') await this.bookings.onPaymentSucceeded(event, c);
      else await this.bookings.onPaymentFailed(event, c);
    });
    subscribe('booking-service.trips', ['trip.cancelled'], (event, c) => this.bookings.onTripCancelled(event, c));
  }

  onApplicationBootstrap() {
    const interval = envInt('EXPIRY_INTERVAL_MS', 15_000);
    const loop = async () => {
      try {
        const n = await this.bookings.expireOverdue();
        if (n > 0) logger.info({ expired: n }, 'expired unpaid bookings');
      } catch (err) {
        logger.warn({ err: (err as Error).message }, 'expiry worker failed');
      }
      this.timer = setTimeout(loop, interval);
    };
    this.timer = setTimeout(loop, interval);
  }

  onApplicationShutdown() {
    if (this.timer) clearTimeout(this.timer);
  }
}
