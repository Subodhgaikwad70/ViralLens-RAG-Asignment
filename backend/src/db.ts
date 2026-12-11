import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from './env';
import { migrate } from './migrate';

export type Sql = {
  query<T = Record<string, unknown>>(
    query: string,
    params?: unknown[],
  ): Promise<{ rows: T[] }>;
};

let singleton: PGlite | null = null;

export function getDb(): PGlite {
  if (!singleton) throw new Error('Database is not ready');
  return singleton;
}

export async function initDatabase(): Promise<PGlite> {
  const pgDir = path.join(env.dataDir, 'pg');
  await fs.mkdir(pgDir, { recursive: true });
  singleton = await PGlite.create(pgDir, { extensions: { vector } });
  await migrate(singleton);
  return singleton;
}

export async function openMemoryDatabase(): Promise<PGlite> {
  const db = await PGlite.create({ extensions: { vector } });
  await migrate(db);
  return db;
}
