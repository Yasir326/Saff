'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

export function AdminMfaForm({ mode, factorId }: { mode: 'mfa_enroll' | 'mfa_verify'; factorId?: string }) {
  const router = useRouter();
  const [qr, setQr] = useState('');
  const [secret, setSecret] = useState('');
  const [currentFactor, setCurrentFactor] = useState(factorId ?? '');
  const [code, setCode] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function start(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/admin/mfa', { method: 'POST', credentials: 'same-origin' });
      const data = (await response.json()) as { factorId?: string; qr?: string; secret?: string; error?: string; alreadyEnrolled?: boolean };
      if (!response.ok || !data.factorId) throw new Error(data.error || 'Unable to start authenticator setup.');
      setCurrentFactor(data.factorId);
      setQr(data.qr ?? '');
      setSecret(data.secret ?? '');
      if (data.alreadyEnrolled) setMessage('Enter the current six-digit code from your authenticator app.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Unable to start authenticator setup.');
    } finally {
      setBusy(false);
    }
  }

  async function confirm(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/admin/mfa', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ factorId: currentFactor, code }),
      });
      if (!response.ok) throw new Error('fail');
      router.refresh();
    } catch {
      setMessage('That code was not accepted.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="saff-card" style={{ maxWidth: 420 }}>
      <h1 style={{ marginTop: 0 }}>Authenticator required</h1>
      <p className="saff-muted">
        Administrator access needs a six-digit authenticator code. Public registration is not available.
      </p>
      {mode === 'mfa_enroll' && !qr ? (
        <form onSubmit={start}>
          <button className="saff-btn" type="submit" disabled={busy}>Set up authenticator</button>
        </form>
      ) : null}
      {qr ? <img src={qr} alt="Authenticator setup code" width={180} height={180} /> : null}
      {secret ? (
        <p className="saff-muted">
          If the code does not scan, enter this setup key in the authenticator app: <strong>{secret}</strong>
        </p>
      ) : null}
      {currentFactor ? (
        <form onSubmit={confirm} style={{ display: 'grid', gap: '0.75rem', marginTop: '0.75rem' }}>
          <label htmlFor="mfa-code" style={{ fontWeight: 600 }}>Six-digit code</label>
          <input id="mfa-code" className="saff-input" inputMode="numeric" pattern="[0-9]{6}" value={code} onChange={(event) => setCode(event.target.value)} required />
          <button className="saff-btn" type="submit" disabled={busy}>Confirm</button>
        </form>
      ) : null}
      <p role="status">{message}</p>
    </section>
  );
}
