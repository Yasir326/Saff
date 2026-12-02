'use client';

import { useState, type FormEvent } from 'react';

export function RecoverForm() {
  const [recoveryCode, setRecoveryCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [newCode, setNewCode] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy || newCode) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/me/recover', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recoveryCode: recoveryCode.trim() }),
      });
      if (response.status === 503) {
        setMessage('Profile recovery is not enabled yet.');
        return;
      }
      if (!response.ok) {
        setMessage('Invalid or expired recovery code.');
        return;
      }
      const data = (await response.json()) as { recoveryCode?: string };
      if (data.recoveryCode) {
        setNewCode(data.recoveryCode);
        setMessage('Profile restored. Save the new recovery code — the old one no longer works.');
      }
    } catch {
      setMessage('Unable to recover this profile. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (newCode) {
    return (
      <div style={{ display: 'grid', gap: '0.85rem', maxWidth: 480 }}>
        <h2 style={{ margin: 0 }}>New recovery code</h2>
        <p className="saff-muted" style={{ margin: 0 }}>
          Your previous code was rotated. Store this replacement privately.
        </p>
        <code
          style={{
            display: 'block',
            wordBreak: 'break-all',
            padding: '0.85rem',
            background: '#f3f7f7',
            borderRadius: 12,
          }}
        >
          {newCode}
        </code>
        <button
          type="button"
          className="saff-btn saff-btn-secondary"
          onClick={() => void navigator.clipboard?.writeText(newCode)}
        >
          Copy recovery code
        </button>
        <a className="saff-btn" href="/check-in" style={{ textDecoration: 'none', textAlign: 'center' }}>
          Continue to check-in
        </a>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} style={{ display: 'grid', gap: '0.85rem', maxWidth: 480 }}>
      <label htmlFor="recovery-code" style={{ fontWeight: 600 }}>
        Recovery code
      </label>
      <input
        id="recovery-code"
        className="saff-input"
        value={recoveryCode}
        onChange={(event) => setRecoveryCode(event.target.value)}
        autoComplete="off"
        spellCheck={false}
        required
        minLength={32}
        disabled={busy}
      />
      <button className="saff-btn" type="submit" disabled={busy}>
        {busy ? 'Recovering…' : 'Recover profile'}
      </button>
      <p role="status" aria-live="polite">
        {message}
      </p>
      <p className="saff-muted" style={{ margin: 0 }}>
        Need a new profile? <a href="/me/register">Create a Saff profile</a>
      </p>
    </form>
  );
}
