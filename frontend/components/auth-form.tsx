'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ApiError, api } from '../lib/api';

export function AuthForm({ mode }: { mode: 'login' | 'signup' }) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const signup = mode === 'signup';

  useEffect(() => {
    api('/auth/me')
      .then(() => router.replace('/workspace'))
      .catch(() => undefined);
  }, [router]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await api(signup ? '/auth/signup' : '/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      router.push('/workspace');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not sign you in.');
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      <section className="hidden flex-col justify-between bg-teal-dark px-10 py-10 text-card lg:flex">
        <p className="font-serif text-3xl">Folio</p>
        <div>
          <p className="font-serif text-4xl leading-tight">A wrong answer is worse than no answer.</p>
          <p className="mt-4 max-w-sm text-sm leading-relaxed text-card/80">
            Folio will refuse when your files do not support a claim, and it will show the passage when they do.
          </p>
        </div>
        <p className="text-sm text-card/70">Your documents stay in this account.</p>
      </section>
      <section className="flex items-center px-6 py-12">
        <form onSubmit={onSubmit} className="mx-auto w-full max-w-sm">
          <p className="font-serif text-3xl lg:hidden">Folio</p>
          <h1 className="mt-6 font-serif text-4xl">{signup ? 'Create your account' : 'Welcome back'}</h1>
          <p className="mt-2 text-sm text-muted">
            {signup ? 'The library you upload is private to this login.' : 'Sign in to the library on this account.'}
          </p>
          <label className="mt-8 block text-sm font-medium" htmlFor="email">
            Email
          </label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="mt-2 w-full rounded-xl border border-line bg-card px-3 py-3"
          />
          <label className="mt-4 block text-sm font-medium" htmlFor="password">
            Password
          </label>
          <input
            id="password"
            type="password"
            autoComplete={signup ? 'new-password' : 'current-password'}
            required
            minLength={8}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className="mt-2 w-full rounded-xl border border-line bg-card px-3 py-3"
          />
          {error && <p className="mt-4 text-sm text-clay">{error}</p>}
          <button
            type="submit"
            disabled={pending}
            className="mt-6 w-full rounded-full bg-teal px-4 py-3 text-sm font-medium text-card disabled:opacity-60"
          >
            {pending ? 'Working…' : signup ? 'Create account' : 'Sign in'}
          </button>
          <p className="mt-4 text-sm text-muted">
            {signup ? (
              <>
                Already have an account?{' '}
                <Link href="/login" className="font-medium text-teal">
                  Sign in
                </Link>
              </>
            ) : (
              <>
                New here?{' '}
                <Link href="/signup" className="font-medium text-teal">
                  Create an account
                </Link>
              </>
            )}
          </p>
        </form>
      </section>
    </main>
  );
}
