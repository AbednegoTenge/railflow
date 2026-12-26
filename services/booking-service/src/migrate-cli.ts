import { closeDb } from './platform/db';
import { logger } from './platform/logger';
import { runMigrations } from './platform/migrate';

runMigrations()
  .then(() => closeDb())
  .catch(async (err) => {
    logger.error({ err }, 'migration failed');
    await closeDb();
    process.exit(1);
  });
