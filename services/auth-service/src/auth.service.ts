import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { SignJWT } from 'jose';
import { envInt } from './platform/config';
import { db, queryOne, tx } from './platform/db';
import { AppError, conflict } from './platform/errors';
import { enqueueEvent } from './platform/events';
import { counter } from './platform/metrics';
import type { Role } from './platform/auth';
import { keyId, privateKey } from './keys';
import { UserRow, findByEmail, findById, insertUser, toPublic } from './users.repo';

const ACCESS_TTL_SECONDS = envInt('ACCESS_TOKEN_TTL_SECONDS', 900);
const REFRESH_TTL_DAYS = envInt('REFRESH_TOKEN_TTL_DAYS', 7);
export const ISSUER = process.env.JWT_ISSUER ?? 'railflow-auth';
export const AUDIENCE = process.env.JWT_AUDIENCE ?? 'railflow';

const logins = counter('auth_logins_total', 'Login attempts', ['result']);
const registrations = counter('auth_registrations_total', 'New passenger registrations');

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class AuthService {
  async register(input: { email: string; password: string; fullName: string; phone?: string }) {
    return this.createUser({ ...input, role: 'PASSENGER' }, true);
  }

  async createUser(input: { email: string; password: string; fullName: string; phone?: string; role: Role }, issueTokens = false) {
    if (await findByEmail(input.email)) throw conflict('EMAIL_TAKEN', 'An account with this email already exists');
    const passwordHash = await bcrypt.hash(input.password, 10);
    const user = await tx(async (c) => {
      const created = await insertUser(c, { ...input, passwordHash });
      await enqueueEvent(c, 'user.registered', {
        userId: created.id,
        email: created.email,
        fullName: created.full_name,
        role: created.role,
      });
      return created;
    });
    if (input.role === 'PASSENGER') registrations.inc();
    return issueTokens ? this.issueTokens(user) : { user: toPublic(user) };
  }

  async login(email: string, password: string) {
    const user = await findByEmail(email);
    const ok = user?.is_active && (await bcrypt.compare(password, user.password_hash));
    if (!ok) {
      logins.inc({ result: 'failed' });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
    }
    logins.inc({ result: 'ok' });
    return this.issueTokens(user);
  }

  /** Rotates the refresh token: the old one is revoked and a new pair is issued. */
  async refresh(refreshToken: string) {
    const row = await queryOne<{ id: string; user_id: string; expires_at: Date; revoked_at: Date | null }>(
      'SELECT id, user_id, expires_at, revoked_at FROM refresh_tokens WHERE token_hash = $1',
      [hashToken(refreshToken)],
    );
    if (!row || row.revoked_at || row.expires_at < new Date()) {
      if (row?.revoked_at) {
        // A revoked token was reused: possible theft, so revoke every session for this user.
        await db().query('UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [row.user_id]);
      }
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Session expired, please sign in again');
    }
    await db().query('UPDATE refresh_tokens SET revoked_at = now() WHERE id = $1', [row.id]);
    const user = await findById(row.user_id);
    if (!user?.is_active) throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Account is not active');
    return this.issueTokens(user);
  }

  async logout(refreshToken: string) {
    await db().query('UPDATE refresh_tokens SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL', [
      hashToken(refreshToken),
    ]);
  }

  private async issueTokens(user: UserRow) {
    const accessToken = await new SignJWT({ role: user.role, email: user.email, name: user.full_name })
      .setProtectedHeader({ alg: 'RS256', kid: keyId })
      .setSubject(user.id)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt()
      .setExpirationTime(`${ACCESS_TTL_SECONDS}s`)
      .sign(privateKey);

    const refreshToken = randomBytes(48).toString('base64url');
    await db().query(`INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))`, [
      user.id,
      hashToken(refreshToken),
      REFRESH_TTL_DAYS,
    ]);
    return { accessToken, refreshToken, expiresIn: ACCESS_TTL_SECONDS, user: toPublic(user) };
  }
}
