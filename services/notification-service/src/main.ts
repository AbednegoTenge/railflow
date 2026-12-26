import './platform/tracing';
import 'reflect-metadata';
import { AppModule } from './app.module';
import { bootstrap } from './platform/bootstrap';
import { envBool } from './platform/config';
import { closeDb, db } from './platform/db';
import { startEvents, stopEvents } from './platform/events';
import { runMigrations } from './platform/migrate';

void bootstrap(AppModule, {
  defaultPort: 3006,
  beforeListen: async () => {
    db();
    if (envBool('MIGRATE_ON_START', false)) await runMigrations();
    await startEvents({ relay: false });
  },
  onShutdown: async () => {
    await stopEvents();
    await closeDb();
  },
});
