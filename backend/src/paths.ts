import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from './env';

export function relativeVersionPath(userId: string, versionId: string): string {
  return `files/${userId}/${versionId}`;
}

export function resolveDataPath(relativePath: string): string {
  const root = path.resolve(env.dataDir);
  const target = path.resolve(root, relativePath);
  const rel = path.relative(root, target);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('Refusing to touch a path outside the data directory.');
  }
  return target;
}

export async function writeUpload(relativePath: string, data: Buffer): Promise<void> {
  const target = resolveDataPath(relativePath);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, data);
}

export async function removeUpload(relativePath: string): Promise<void> {
  await fs.rm(resolveDataPath(relativePath), { force: true });
}

export async function sweepOrphanFiles(liveRelativePaths: Set<string>): Promise<void> {
  const root = path.resolve(env.dataDir);
  const filesRoot = path.join(root, 'files');
  let files: string[] = [];
  try {
    files = await walk(filesRoot);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw error;
  }
  for (const absolute of files) {
    const relative = path.relative(root, absolute).split(path.sep).join('/');
    if (!liveRelativePaths.has(relative)) await fs.rm(absolute, { force: true });
  }
}

async function walk(dir: string): Promise<string[]> {
  const out: string[] = [];
  const items = await fs.readdir(dir, { withFileTypes: true });
  for (const item of items) {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) out.push(...(await walk(full)));
    else if (item.isFile()) out.push(full);
  }
  return out;
}
