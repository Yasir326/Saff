'use client';

import { useState, type FormEvent } from 'react';
import { QIADATS, type QiadatSlug } from '@/lib/qiadats';

export function RegisterForm({ atfalEnabled = false }: { atfalEnabled?: boolean }) {
  const [qiadat, setQiadat] = useState<QiadatSlug>(QIADATS[0]?.slug ?? 'manchester-west');
  const [cohort, setCohort] = useState<'khadim' | 'tifl'>('khadim');
  const [guardianAttested, setGuardianAttested] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy || recoveryCode) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/me/register', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          qiadat,
          cohort,
          ...(cohort === 'tifl' ? { guardianAttested } : {}),
        }),
      });
      if (response.status === 503) {
        setMessage('Self-registration is not enabled yet.');
        return;
      }
      if (!response.ok) {
        setMessage('Unable to create your profile. Check your choices and try again.');
        return;
      }
      const data = (await response.json()) as { registered?: boolean; recoveryCode?: string };
      if (data.recoveryCode) {
        setRecoveryCode(data.recoveryCode);
        setMessage('Profile created. Save your recovery code now — it is shown only once.');
      } else {
        setMessage('You already have a profile on this device.');
      }
    } catch {
      setMessage('Unable to create your profile. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  if (recoveryCode) {
    return (
      <div className="saff-card" style={{ display: 'grid', gap: '0.85rem', maxWidth: 480 }}>
        <h2 style={{ margin: 0 }}>Save your recovery code</h2>
        <p className="saff-muted" style={{ margin: 0 }}>
          This code restores your Saff profile on a new phone. Store it privately. Do not share it or put it in a URL.
        </p>
        <code
          style={{
            display: 'block',
            wordBreak: 'break-all',
            padding: '0.85rem',
            background: '#f3f7f7',
            borderRadius: 12,
            fontSize: '0.95rem',
          }}
        >
          {recoveryCode}
        </code>
        <button
          type="button"
          className="saff-btn saff-btn-secondary"
          onClick={() => void navigator.clipboard?.writeText(recoveryCode)}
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
      <label htmlFor="qiadat" style={{ fontWeight: 600 }}>
        Your Qiadat
      </label>
      <select
        id="qiadat"
        className="saff-input"
        value={qiadat}
        onChange={(event) => setQiadat(event.target.value as QiadatSlug)}
        required
        disabled={busy}
      >
        {QIADATS.map((item) => (
          <option key={item.slug} value={item.slug}>
            {item.label}
          </option>
        ))}
      </select>
      <p className="saff-muted" style={{ margin: 0, fontSize: '0.9rem' }}>
        Self-declared Qiadat. Mosque choice at check-in does not change this.
      </p>

      <fieldset style={{ border: 0, padding: 0, margin: 0, display: 'grid', gap: '0.5rem' }}>
        <legend style={{ fontWeight: 600 }}>Cohort</legend>
        <label>
          <input
            type="radio"
            name="cohort"
            value="khadim"
            checked={cohort === 'khadim'}
            onChange={() => setCohort('khadim')}
            disabled={busy}
          />{' '}
          Khadim
        </label>
        <label style={{ opacity: atfalEnabled ? 1 : 0.55 }}>
          <input
            type="radio"
            name="cohort"
            value="tifl"
            checked={cohort === 'tifl'}
            onChange={() => setCohort('tifl')}
            disabled={busy || !atfalEnabled}
          />{' '}
          Tifl {atfalEnabled ? '' : '(unavailable until safeguarding approval)'}
        </label>
      </fieldset>

      {cohort === 'tifl' && atfalEnabled ? (
        <label>
          <input
            type="checkbox"
            checked={guardianAttested}
            onChange={(event) => setGuardianAttested(event.target.checked)}
            required
            disabled={busy}
          />{' '}
          A parent or guardian is present and agrees to create this profile.
        </label>
      ) : null}

      <button className="saff-btn" type="submit" disabled={busy}>
        {busy ? 'Creating…' : 'Create profile'}
      </button>
      <p role="status" aria-live="polite">
        {message}
      </p>
      <p className="saff-muted" style={{ margin: 0 }}>
        Already registered on another device? <a href="/me/recover">Recover your profile</a>
      </p>
    </form>
  );
}
