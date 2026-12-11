import { Router } from 'express';
import { z } from 'zod';
import { clearSessionCookie, hashPassword, requireUser, setSessionCookie, verifyPassword } from '../auth';
import { getDb } from '../db';
import { HttpError } from '../errors';
import { clientIp, rateLimit } from '../rate-limit';
import { createUser, findUserByEmail, findUserById } from '../store/users';
import { wrap } from './wrap';

const credentials = z.object({
  email: z.email(),
  password: z.string().min(8).max(200),
});

function readCredentials(body: unknown): { email: string; password: string } {
  const record = typeof body === 'object' && body ? (body as { email?: unknown; password?: unknown }) : {};
  const parsed = credentials.safeParse({
    email: typeof record.email === 'string' ? record.email.trim().toLowerCase() : '',
    password: record.password,
  });
  if (!parsed.success) {
    throw new HttpError(400, 'Enter a valid email and a password of at least 8 characters.');
  }
  return parsed.data;
}

export const authRouter = Router();

authRouter.post(
  '/signup',
  wrap(async (req, res) => {
    const ip = clientIp(
      typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'] : undefined,
      req.ip,
    );
    if (!rateLimit(`signup:${ip}`, 20, 15 * 60 * 1000)) {
      throw new HttpError(429, 'Too many sign-up attempts. Wait a few minutes and try again.');
    }
    const { email, password } = readCredentials(req.body);
    const db = getDb();
    const existing = await findUserByEmail(db, email);
    if (existing) throw new HttpError(409, 'An account with that email already exists.');
    let user;
    try {
      user = await createUser(db, email, await hashPassword(password));
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message.includes('23505') || /unique|duplicate/i.test(message)) {
        throw new HttpError(409, 'An account with that email already exists.');
      }
      throw error;
    }
    setSessionCookie(res, user.id);
    res.status(201).json({ user });
  }),
);

authRouter.post(
  '/login',
  wrap(async (req, res) => {
    const ip = clientIp(
      typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'] : undefined,
      req.ip,
    );
    if (!rateLimit(`login:${ip}`, 20, 15 * 60 * 1000)) {
      throw new HttpError(429, 'Too many sign-in attempts. Wait a few minutes and try again.');
    }
    const { email, password } = readCredentials(req.body);
    const user = await findUserByEmail(getDb(), email);
    const valid = await verifyPassword(password, user?.passwordHash ?? '');
    if (!user || !valid) throw new HttpError(401, 'Email or password is wrong.');
    setSessionCookie(res, user.id);
    res.json({ user: { id: user.id, email: user.email, createdAt: user.createdAt } });
  }),
);

authRouter.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

authRouter.get(
  '/me',
  requireUser,
  wrap(async (req, res) => {
    const user = await findUserById(getDb(), req.userId as string);
    if (!user) throw new HttpError(401, 'Sign in to continue.');
    res.json({ user });
  }),
);
