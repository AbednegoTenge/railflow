import { PoolClient } from 'pg';
import { Db, query, queryOne } from './platform/db';
import type { Role } from './platform/auth';

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  full_name: string;
  phone: string | null;
  role: Role;
  is_active: boolean;
  created_at: Date;
}

export interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  phone: string | null;
  role: Role;
  isActive: boolean;
  createdAt: Date;
}

export function toPublic(u: UserRow): PublicUser {
  return {
    id: u.id,
    email: u.email,
    fullName: u.full_name,
    phone: u.phone,
    role: u.role,
    isActive: u.is_active,
    createdAt: u.created_at,
  };
}

export const findByEmail = (email: string, c?: Db) => queryOne<UserRow>('SELECT * FROM users WHERE lower(email) = lower($1)', [email], c);

export const findById = (id: string, c?: Db) => queryOne<UserRow>('SELECT * FROM users WHERE id = $1', [id], c);

export async function insertUser(
  c: PoolClient,
  u: { email: string; passwordHash: string; fullName: string; phone?: string | null; role: Role },
) {
  return (await queryOne<UserRow>(
    `INSERT INTO users (email, password_hash, full_name, phone, role)
     VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [u.email.toLowerCase(), u.passwordHash, u.fullName, u.phone ?? null, u.role],
    c,
  ))!;
}

export const listUsers = (role?: string, limit = 50, offset = 0) =>
  query<UserRow>(`SELECT * FROM users WHERE ($1::text IS NULL OR role = $1) ORDER BY created_at DESC LIMIT $2 OFFSET $3`, [
    role ?? null,
    limit,
    offset,
  ]);
