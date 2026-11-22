'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

export function AdminLoginForm({ mode }: { mode: 'synthetic' | 'postgres' }) {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(mode === 'synthetic' ? { token } : { email, password }),
      });
      if (!res.ok) throw new Error('fail');
      router.refresh();
    } catch {
      setMessage('Unable to sign in.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
    <form onSubmit={onSubmit} style={{ display: 'grid', gap: '0.75rem', maxWidth: 360 }}>
      {mode === 'synthetic' ? (
        <>
          <label htmlFor="staff-token" style={{ fontWeight: 600 }}>
            Staff access token
          </label>
          <input
            id="staff-token"
            className="saff-input"
            type="password"
            value={token}
            onChange={(event) => setToken(event.target.value)}
            autoComplete="off"
            required
            disabled={busy}
          />
        </>
      ) : (
        <>
          <label htmlFor="staff-email" style={{ fontWeight: 600 }}>
            Administrator email
          </label>
          <input
            id="staff-email"
            className="saff-input"
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            autoComplete="username"
            required
            disabled={busy}
          />
          <label htmlFor="staff-password" style={{ fontWeight: 600 }}>
            Password
          </label>
          <input
            id="staff-password"
            className="saff-input"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            required
            disabled={busy}
          />
        </>
      )}
      <button className="saff-btn" type="submit" disabled={busy}>
        Sign in
      </button>
      <p className="saff-muted" style={{ fontSize: '0.85rem', margin: 0 }}>
        {mode === 'synthetic'
          ? 'Synthetic test sign-in. This token is not accepted when the database is connected.'
          : 'Sign in with your Supabase administrator account. New accounts cannot be created here.'}
      </p>
      <p role="status">{message}</p>
    </form>
    {mode === 'postgres' ? (
      <form
        onSubmit={async (event) => {
          event.preventDefault();
          if (!email) {
            setMessage('Enter your email to receive a reset link.');
            return;
          }
          await fetch('/api/admin/recover', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email }),
          });
          setMessage('If that account exists, a password reset link has been sent.');
        }}
        style={{ marginTop: '0.75rem' }}
      >
        <button className="saff-btn saff-btn-secondary" type="submit">Email a password reset</button>
      </form>
    ) : null}
    </>
  );
}
