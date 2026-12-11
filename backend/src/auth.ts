import bcrypt from 'bcryptjs';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { env, jwtSecret } from './env';
import { HttpError } from './errors';

const COOKIE = 'folio_session';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

declare global {
  namespace Express {
    interface Request {
      userId?: string;
    }
  }
}

let dummyHash: string | null = null;

export async function warmAuth(): Promise<void> {
  dummyHash = await bcrypt.hash('folio-timing-pad', 12);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  const pad = dummyHash ?? (await bcrypt.hash('folio-timing-pad', 12));
  dummyHash = pad;
  return bcrypt.compare(password, passwordHash || pad);
}

export function signSession(userId: string): string {
  return jwt.sign({ sub: userId }, jwtSecret(), { expiresIn: '7d', algorithm: 'HS256' });
}

export function readSession(token: string): string | null {
  try {
    const payload = jwt.verify(token, jwtSecret(), { algorithms: ['HS256'] });
    if (typeof payload === 'string' || typeof payload.sub !== 'string') return null;
    return payload.sub;
  } catch {
    return null;
  }
}

export function setSessionCookie(res: Response, userId: string): void {
  res.cookie(COOKIE, signSession(userId), {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.cookieSecure,
    path: '/',
    maxAge: WEEK_MS,
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(COOKIE, { path: '/', sameSite: 'lax', secure: env.cookieSecure });
}

export function requireUser(req: Request, _res: Response, next: NextFunction): void {
  const token = req.cookies?.[COOKIE];
  const userId = typeof token === 'string' ? readSession(token) : null;
  if (!userId) {
    next(new HttpError(401, 'Sign in to continue.'));
    return;
  }
  req.userId = userId;
  next();
}
