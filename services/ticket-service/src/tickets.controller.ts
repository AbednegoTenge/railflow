import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, CurrentUserInfo, Roles } from './platform/auth';
import { publicKeyPem } from './signing';
import { TicketsService } from './tickets.service';

const ValidateSchema = z.object({ code: z.string().trim().min(4).max(1000), tripId: z.uuid().optional() });
const DateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}/);

@Controller('tickets')
export class TicketsController {
  constructor(private readonly tickets: TicketsService) {}

  @Get()
  list(@CurrentUser() user: CurrentUserInfo, @Query('bookingId') bookingId?: string) {
    return this.tickets.list(user, bookingId ? z.uuid().parse(bookingId) : undefined);
  }

  /** Lets scanners verify QR signatures offline. */
  @Get('public-key')
  publicKey() {
    return { algorithm: 'Ed25519', publicKeyPem };
  }

  @Get('stats')
  @Roles('ADMIN')
  stats(@Query('from') from?: string, @Query('to') to?: string) {
    const end = to ? DateStr.parse(to) : new Date(Date.now() + 86400_000).toISOString().slice(0, 10);
    const start = from ? DateStr.parse(from) : new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
    return this.tickets.stats(start, end);
  }

  @Post('validate')
  @Roles('STAFF', 'ADMIN')
  @HttpCode(200)
  validate(@Body() body: unknown, @CurrentUser() user: CurrentUserInfo) {
    const { code, tripId } = ValidateSchema.parse(body);
    return this.tickets.validate(user, code, tripId);
  }

  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() user: CurrentUserInfo) {
    return this.tickets.get(user, id);
  }
}

@Controller('trips')
export class ManifestController {
  constructor(private readonly tickets: TicketsService) {}

  @Get(':tripId/manifest')
  @Roles('STAFF', 'ADMIN')
  manifest(@Param('tripId') tripId: string) {
    return this.tickets.manifest(tripId);
  }
}
