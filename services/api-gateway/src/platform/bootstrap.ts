import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { envInt } from './config';
import { AllExceptionsFilter } from './errors';
import { markShuttingDown } from './health';
import { httpMiddleware, internalTokenMiddleware } from './http';
import { logger, NestPinoLogger } from './logger';
import { shutdownTracing } from './tracing';

export interface BootstrapOptions {
  defaultPort: number;
  /** Extra work before the HTTP server starts, e.g. migrations or event consumers. */
  beforeListen?: (app: NestExpressApplication) => Promise<void>;
  /** Cleanup on SIGTERM after the server stops accepting connections. */
  onShutdown?: () => Promise<void>;
  /** Set false for the gateway, which is the public edge. */
  requireInternalToken?: boolean;
  /** Set false for the gateway so request bodies are streamed to upstreams untouched. */
  parseBody?: boolean;
}

export async function bootstrap(module: unknown, options: BootstrapOptions): Promise<NestExpressApplication> {
  const app = await NestFactory.create<NestExpressApplication>(module as any, {
    logger: new NestPinoLogger(),
    bufferLogs: true,
    bodyParser: false,
  });
  app.disable('x-powered-by');
  app.set('trust proxy', true);
  app.use(httpMiddleware);
  if (options.requireInternalToken !== false) app.use(internalTokenMiddleware);
  if (options.parseBody !== false) app.useBodyParser('json', { limit: '256kb' });
  app.setGlobalPrefix('api/v1', { exclude: ['healthz', 'readyz', 'metrics', '.well-known/{*path}'] });
  app.useGlobalFilters(new AllExceptionsFilter());

  await options.beforeListen?.(app);

  const port = envInt('PORT', options.defaultPort);
  await app.listen(port, '0.0.0.0');
  logger.info({ port }, 'service started');

  let closing = false;
  const shutdown = async (signal: string) => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, 'shutting down');
    markShuttingDown();
    // Give the load balancer time to notice /readyz failing before we stop accepting connections.
    await new Promise((r) => setTimeout(r, envInt('SHUTDOWN_DELAY_MS', 3000)));
    try {
      await app.close();
      await options.onShutdown?.();
      await shutdownTracing();
    } catch (err) {
      logger.error({ err }, 'error during shutdown');
    }
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  return app;
}
