import cookieParser from 'cookie-parser';
import express, { type ErrorRequestHandler } from 'express';
import multer from 'multer';
import { getDb } from './db';
import { HttpError } from './errors';
import { authRouter } from './routes/auth';
import { conversationRouter } from './routes/conversations';
import { documentRouter } from './routes/documents';

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });
  app.use((req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
      console.log(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - started}ms`);
    });
    next();
  });
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/health', async (_req, res, next) => {
    try {
      await getDb().query('SELECT 1 AS ok');
      res.json({ ok: true });
    } catch (error) {
      next(error);
    }
  });

  app.use('/auth', authRouter);
  app.use('/documents', documentRouter);
  app.use('/conversations', conversationRouter);

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'Files need to be 20 MB or smaller.' });
      return;
    }
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error(`Request failed: ${err instanceof Error ? err.name : 'error'}`);
    res.status(500).json({ error: 'Something went wrong.' });
  };
  app.use(onError);
  return app;
}
