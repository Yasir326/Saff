'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

export function EnrolForm({ initialToken = '' }: { initialToken?: string }) {
  const router = useRouter();
  const [token, setToken] = useState(initialToken);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch('/api/me/enrol', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token.trim() }),
      });
      if (!res.ok) throw new Error('fail');
      setMessage('Device verified.');
      router.push('/me');
      router.refresh();
    } catch {
      setMessage('Unable to verify this device. Ask the organiser for a new code.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} style={{ display: 'grid', gap: '0.85rem', maxWidth: 420 }}>
      <label htmlFor="enrol-token" style={{ fontWeight: 600 }}>
        Enrolment code
      </label>
      <input
        id="enrol-token"
        className="saff-input"
        value={token}
        onChange={(e) => setToken(e.target.value)}
        autoComplete="off"
        required
        disabled={busy}
      />
      <button className="saff-btn" type="submit" disabled={busy}>
        {busy ? 'Verifying…' : 'Verify device'}
      </button>
      <p role="status" aria-live="polite">
        {message}
      </p>
    </form>
  );
}
