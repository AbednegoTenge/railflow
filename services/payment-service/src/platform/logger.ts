import pino from 'pino';
import { trace } from '@opentelemetry/api';
import type { LoggerService } from '@nestjs/common';
import { serviceName } from './config';
import { requestContext } from './request-context';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? 'info',
  base: { service: serviceName },
  timestamp: pino.stdTimeFunctions.isoTime,
  messageKey: 'message',
  formatters: {
    level: (label) => ({ level: label }),
  },
  mixin() {
    const ctx = requestContext.getStore();
    const span = trace.getActiveSpan();
    return {
      ...(ctx ? { requestId: ctx.requestId } : {}),
      ...(span ? { traceId: span.spanContext().traceId } : {}),
    };
  },
});

/** Routes NestJS's own log lines through pino so everything is JSON. */
export class NestPinoLogger implements LoggerService {
  log(message: unknown, context?: string) {
    logger.info({ context }, String(message));
  }
  error(message: unknown, stack?: string, context?: string) {
    logger.error({ context, stack }, String(message));
  }
  warn(message: unknown, context?: string) {
    logger.warn({ context }, String(message));
  }
  debug(message: unknown, context?: string) {
    logger.debug({ context }, String(message));
  }
  verbose(message: unknown, context?: string) {
    logger.trace({ context }, String(message));
  }
}
