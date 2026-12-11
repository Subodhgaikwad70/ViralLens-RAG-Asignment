import { config } from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(here, '../..');

config({ path: path.join(repoRoot, '.env') });

const PLACEHOLDER_SECRET = 'replace-with-a-long-random-string';

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

export const env = {
  port: int('PORT', 4000),
  host: process.env.HOST || '127.0.0.1',
  dataDir: path.resolve(repoRoot, process.env.DATA_DIR || 'data'),
  openaiApiKey: process.env.OPENAI_API_KEY || '',
  openaiBaseUrl: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
  chatModel: process.env.OPENAI_CHAT_MODEL || 'gpt-4o-mini',
  embedModel: process.env.OPENAI_EMBED_MODEL || 'text-embedding-3-small',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
};

export const EMBEDDING_DIMS = 1536;

export function assertServerEnv(): void {
  const secret = process.env.JWT_SECRET || '';
  if (secret.length < 16 || secret === PLACEHOLDER_SECRET) {
    throw new Error(
      'Set JWT_SECRET in .env to a random string of at least 16 characters. The placeholder in .env.example is not accepted.',
    );
  }
}

export function jwtSecret(): string {
  const secret = process.env.JWT_SECRET || '';
  if (secret.length < 16 || secret === PLACEHOLDER_SECRET) {
    throw new Error('JWT_SECRET is not configured.');
  }
  return secret;
}
