import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { RolesGuard } from './platform/auth';
import { subscribe } from './platform/events';
import { HealthController } from './platform/health';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';

@Module({
  controllers: [HealthController, PaymentsController],
  providers: [PaymentsService, { provide: APP_GUARD, useClass: RolesGuard }],
})
export class AppModule {
  constructor(payments: PaymentsService) {
    subscribe('payment-service.refunds', ['booking.cancelled', 'booking.refund_requested'], async (event, c) => {
      if (event.type === 'booking.cancelled') await payments.onBookingCancelled(event, c);
      else await payments.onRefundRequested(event, c);
    });
  }
}
