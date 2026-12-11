import { warmAuth } from './auth';
import { createApp } from './app';
import { initDatabase } from './db';
import { assertServerEnv, env } from './env';
import { recoverInterrupted } from './migrate';
import { sweepOrphanFiles } from './paths';
import { listVersionPaths } from './store/documents';

assertServerEnv();
if (!env.openaiApiKey) {
  console.warn('OPENAI_API_KEY is not set. Upload and chat will fail until you add it to .env and restart.');
}

const db = await initDatabase();
await recoverInterrupted(db);
await sweepOrphanFiles(new Set(await listVersionPaths(db)));
await warmAuth();

const app = createApp();
app.listen(env.port, env.host, () => {
  console.log(`Folio API listening on http://${env.host}:${env.port}`);
});
