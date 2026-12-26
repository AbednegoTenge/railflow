import { Body, Controller, Get, Headers, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, CurrentUserInfo, Roles } from './platform/auth';
import { badRequest } from './platform/errors';
import { PaymentsService } from './payments.service';

const PaySchema = z.discriminatedUnion('method', [
  z.object({
    bookingId: z.uuid(),
    method: z.literal('CARD'),
    card: z.object({
      number: z.string().regex(/^[\d ]{12,23}$/, 'Card number looks wrong'),
      expiry: z.string().regex(/^(0[1-9]|1[0-2])\/\d{2}$/, 'Use MM/YY'),
      cvc: z.string().regex(/^\d{3,4}$/),
      name: z.string().trim().min(2).max(120),
    }),
  }),
  z.object({
    bookingId: z.uuid(),
    method: z.literal('MOBILE_MONEY'),
    mobileMoney: z.object({
      phone: z.string().regex(/^\+?[\d ]{9,15}$/, 'Phone number looks wrong'),
      network: z.enum(['MTN', 'TELECEL', 'AIRTELTIGO']),
    }),
  }),
]);

const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}/);

@Controller('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post()
  @Roles('PASSENGER', 'ADMIN')
  pay(@Body() body: unknown, @Headers('idempotency-key') key: string | undefined, @CurrentUser() user: CurrentUserInfo) {
    if (!key || key.length < 8 || key.length > 100) {
      throw badRequest('IDEMPOTENCY_KEY_REQUIRED', 'Send a unique Idempotency-Key header with each payment');
    }
    return this.payments.pay(user, key, PaySchema.parse(body));
  }

  @Get()
  list(@CurrentUser() user: CurrentUserInfo, @Query('bookingId') bookingId?: string) {
    return this.payments.list(user, bookingId ? z.uuid().parse(bookingId) : undefined);
  }

  @Get('stats')
  @Roles('ADMIN')
  stats(@Query('from') from?: string, @Query('to') to?: string) {
    const end = to ? DateStr.parse(to) : new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
    const start = from ? DateStr.parse(from) : new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
    return this.payments.stats(start, end);
  }

  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() user: CurrentUserInfo) {
    return this.payments.get(user, id);
  }
}
