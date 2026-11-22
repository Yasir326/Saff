'use client';

import { createBrowserClient } from '@supabase/ssr';
import { useState, type FormEvent } from 'react';

export function AdminResetForm() {
  const [password, setPassword] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const supabase = createBrowserClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
        process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? '',
      );
      const updated = await supabase.auth.updateUser({ password });
      if (updated.error) throw new Error('fail');
      setMessage('Password updated. Return to admin and sign in.');
    } catch {
      setMessage('Unable to update the password. Open the latest reset link and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} style={{ display: 'grid', gap: '0.75rem', maxWidth: 360 }}>
      <label htmlFor="new-password" style={{ fontWeight: 600 }}>New password</label>
      <input id="new-password" className="saff-input" type="password" minLength={8} value={password} onChange={(event) => setPassword(event.target.value)} required />
      <button className="saff-btn" type="submit" disabled={busy}>Update password</button>
      <p role="status">{message}</p>
    </form>
  );
}
