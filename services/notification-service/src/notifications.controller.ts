import { Controller, Get, Query } from '@nestjs/common';
import { Roles } from './platform/auth';
import { query } from './platform/db';

/** Admin view of recent emails. Not routed by the gateway by default; handy for debugging. */
@Controller('notifications')
@Roles('ADMIN')
export class NotificationsController {
  @Get()
  list(@Query('recipient') recipient?: string) {
    return query(
      `SELECT id, event_type AS "eventType", recipient, subject, status, error, created_at AS "createdAt"
       FROM notifications WHERE ($1::text IS NULL OR recipient = $1) ORDER BY created_at DESC LIMIT 100`,
      [recipient ?? null],
    );
  }
}
