import 'reflect-metadata';
import bcrypt from 'bcryptjs';
import { closeDb, db } from './platform/db';
import { logger } from './platform/logger';

const DEMO_PASSWORD = process.env.SEED_PASSWORD ?? 'Password123!';

const users = [
  { email: 'admin@railflow.dev', fullName: 'Ama Admin', role: 'ADMIN' },
  { email: 'staff@railflow.dev', fullName: 'Kofi Conductor', role: 'STAFF' },
  { email: 'passenger@railflow.dev', fullName: 'Esi Mensah', role: 'PASSENGER' },
];

async function main() {
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  for (const u of users) {
    await db().query(
      `INSERT INTO users (email, password_hash, full_name, role) VALUES ($1, $2, $3, $4)
       ON CONFLICT (lower(email)) DO NOTHING`,
      [u.email, hash, u.fullName, u.role],
    );
  }
  logger.info({ users: users.map((u) => u.email) }, 'seeded demo users');
  await closeDb();
}

main().catch(async (err) => {
  logger.error({ err }, 'seed failed');
  await closeDb();
  process.exit(1);
});
