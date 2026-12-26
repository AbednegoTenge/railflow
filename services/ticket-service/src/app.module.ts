import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RolesGuard } from './platform/auth';
import { subscribe } from './platform/events';
import { HealthController } from './platform/health';
import { ManifestController, TicketsController } from './tickets.controller';
import { TicketsService } from './tickets.service';

@Module({
  controllers: [HealthController, TicketsController, ManifestController],
  providers: [TicketsService, { provide: APP_GUARD, useClass: RolesGuard }],
})
export class AppModule {
  constructor(tickets: TicketsService) {
    subscribe('ticket-service.bookings', ['booking.confirmed', 'booking.cancelled'], async (event, c) => {
      if (event.type === 'booking.confirmed') await tickets.onBookingConfirmed(event, c);
      else await tickets.onBookingCancelled(event, c);
    });
  }
}
