'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

export function AdminLoginForm() {
  const router = useRouter();
  const [token, setToken] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch('/api/admin/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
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
    <form onSubmit={onSubmit} style={{ display: 'grid', gap: '0.75rem', maxWidth: 360 }}>
      <label htmlFor="staff-token" style={{ fontWeight: 600 }}>
        Staff access token
      </label>
      <input
        id="staff-token"
        className="saff-input"
        type="password"
        value={token}
        onChange={(e) => setToken(e.target.value)}
        autoComplete="off"
        required
        disabled={busy}
      />
      <button className="saff-btn" type="submit" disabled={busy}>
        Sign in
      </button>
      <p className="saff-muted" style={{ fontSize: '0.85rem', margin: 0 }}>
        Development default: <code>saff-dev-staff</code>. Production uses Supabase Auth + MFA.
      </p>
      <p role="status">{message}</p>
    </form>
  );
}
