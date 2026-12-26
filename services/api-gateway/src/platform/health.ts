import { Controller, Get, Header, HttpException, HttpStatus } from '@nestjs/common';
import { registry } from './metrics';

type Check = () => Promise<void>;
const checks = new Map<string, Check>();
let shuttingDown = false;

export function registerReadinessCheck(name: string, check: Check): void {
  checks.set(name, check);
}

export function markShuttingDown(): void {
  shuttingDown = true;
}

@Controller()
export class HealthController {
  @Get('healthz')
  liveness() {
    return { status: 'ok' };
  }

  @Get('readyz')
  async readiness() {
    const results: Record<string, string> = {};
    let ready = !shuttingDown;
    await Promise.all(
      [...checks.entries()].map(async ([name, check]) => {
        try {
          await Promise.race([check(), new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 2000))]);
          results[name] = 'ok';
        } catch (err) {
          ready = false;
          results[name] = (err as Error).message;
        }
      }),
    );
    const body = { status: ready ? 'ready' : 'not_ready', shuttingDown, checks: results };
    if (!ready) throw new HttpException(body, HttpStatus.SERVICE_UNAVAILABLE);
    return body;
  }

  @Get('metrics')
  @Header('Content-Type', registry.contentType)
  metrics() {
    return registry.metrics();
  }
}
