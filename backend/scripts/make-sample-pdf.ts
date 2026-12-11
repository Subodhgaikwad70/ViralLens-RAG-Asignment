import fs from 'node:fs/promises';
import path from 'node:path';
import { repoRoot } from '../src/env';
import { buildAcmePdf } from './sample-pdf';

const dir = path.join(repoRoot, 'samples');
await fs.mkdir(dir, { recursive: true });
await fs.writeFile(path.join(dir, 'acme-order-v1.pdf'), await buildAcmePdf(1));
await fs.writeFile(path.join(dir, 'acme-order-v2.pdf'), await buildAcmePdf(2));
console.log(`Wrote sample PDFs to ${dir}`);
