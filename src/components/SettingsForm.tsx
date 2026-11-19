'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

export function SettingsForm({ celebrationsEnabled }: { celebrationsEnabled: boolean }) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(celebrationsEnabled);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function save(next: boolean) {
    setBusy(true);
    setMessage('');
    try {
      const res = await fetch('/api/me/settings', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ celebrationsEnabled: next }),
      });
      if (!res.ok) throw new Error('fail');
      setEnabled(next);
      setMessage('Saved.');
      router.refresh();
    } catch {
      setMessage('Unable to save settings.');
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    setBusy(true);
    await fetch('/api/me/logout', { method: 'POST', credentials: 'same-origin' });
    router.push('/');
    router.refresh();
  }

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <label style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', minHeight: 44 }}>
        <input
          type="checkbox"
          checked={enabled}
          disabled={busy}
          onChange={(e) => save(e.target.checked)}
        />
        Show badge celebrations after check-in
      </label>
      <button type="button" className="saff-btn saff-btn-secondary" onClick={logout} disabled={busy}>
        Sign out this device
      </button>
      <p role="status" aria-live="polite" className="saff-muted">
        {message}
      </p>
      <p className="saff-muted" style={{ fontSize: '0.9rem' }}>
        Saff stores only a pseudonymous attendance record on verified devices. Participation is
        voluntary. Contact your regional Tarbiyyat office for privacy requests.
      </p>
    </div>
  );
}
