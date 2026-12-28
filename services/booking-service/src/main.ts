import './platform/tracing';
import 'reflect-metadata';
import { AppModule } from './app.module';
import { bootstrap } from './platform/bootstrap';
import { envBool } from './platform/config';
import { closeDb, db } from './platform/db';
import { startEvents, stopEvents } from './platform/events';
import { runMigrations } from './platform/migrate';
import { redis } from './redis';


void bootstrap(AppModule, {
  defaultPort: 3003,
  beforeListen: async () => {
    db();
    if (envBool('MIGRATE_ON_START', false)) await runMigrations();
    await startEvents({ relay: true });
  },
  onShutdown: async () => {
    await stopEvents();
    redis.disconnect();
    await closeDb();
  },
});

// testing cicd
