import type { Sql } from '../db';
import { asString, iso } from '../json';
import type { UserRecord } from '../types';

type UserRow = {
  id: string;
  email: string;
  password_hash?: string;
  created_at: string;
};

function mapUser(row: UserRow): UserRecord {
  return { id: asString(row.id), email: asString(row.email), createdAt: iso(row.created_at) };
}

export async function createUser(db: Sql, email: string, passwordHash: string): Promise<UserRecord> {
  const result = await db.query<UserRow>(
    `INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email, created_at`,
    [email, passwordHash],
  );
  return mapUser(result.rows[0]);
}

export async function findUserByEmail(
  db: Sql,
  email: string,
): Promise<(UserRecord & { passwordHash: string }) | null> {
  const result = await db.query<UserRow>(
    `SELECT id, email, password_hash, created_at FROM users WHERE email = $1`,
    [email],
  );
  const row = result.rows[0];
  if (!row) return null;
  return { ...mapUser(row), passwordHash: asString(row.password_hash) };
}

export async function findUserById(db: Sql, id: string): Promise<UserRecord | null> {
  const result = await db.query<UserRow>(`SELECT id, email, created_at FROM users WHERE id = $1`, [id]);
  return result.rows[0] ? mapUser(result.rows[0]) : null;
}
