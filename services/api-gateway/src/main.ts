import './platform/tracing';
import 'reflect-metadata';
import type { Server } from 'node:http';
import { AppModule } from './app.module';
import { bootstrap } from './platform/bootstrap';
import { gatewayMiddleware, handleUpgrade } from './proxy';
import { closeRateLimiter } from './rate-limit';

const origins = (process.env.CORS_ORIGINS ?? 'http://localhost:5173,http://localhost:5174,http://localhost:5175')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

void bootstrap(AppModule, {
  defaultPort: 8080,
  requireInternalToken: false,
  parseBody: false,
  beforeListen: async (app) => {
    app.enableCors({
      origin: origins,
      credentials: true,
      exposedHeaders: ['X-Request-Id', 'X-RateLimit-Remaining', 'Retry-After'],
      maxAge: 600,
    });
    app.use(gatewayMiddleware);
    (app.getHttpServer() as Server).on('upgrade', handleUpgrade);
  },
  onShutdown: async () => closeRateLimiter(),
});
