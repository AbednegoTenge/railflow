import { Pool, PoolClient, QueryResultRow } from 'pg';
import { env, envInt } from './config';
import { registerReadinessCheck } from './health';
import { logger } from './logger';

let pool: Pool | undefined;

export function db(): Pool {
  if (!pool) {
    pool = new Pool({
      connectionString: env('DATABASE_URL'),
      max: envInt('DB_POOL_MAX', 10),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 5_000,
    });
    pool.on('error', (err) => logger.error({ err }, 'postgres pool error'));
    registerReadinessCheck('postgres', async () => {
      await pool!.query('SELECT 1');
    });
  }
  return pool;
}

export type Db = Pool | PoolClient;

export async function query<T extends QueryResultRow = any>(sql: string, params: unknown[] = [], client: Db = db()) {
  const result = await client.query<T>(sql, params);
  return result.rows;
}

export async function queryOne<T extends QueryResultRow = any>(sql: string, params: unknown[] = [], client: Db = db()) {
  const rows = await query<T>(sql, params, client);
  return rows[0] as T | undefined;
}

/** Runs fn inside a transaction, committing on success and rolling back on error. */
export async function tx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

export async function closeDb(): Promise<void> {
  await pool?.end();
  pool = undefined;
}
