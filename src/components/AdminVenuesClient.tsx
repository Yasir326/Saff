'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

export function AdminVenuesClient({
  venues,
}: {
  venues: { id: string; slug: string; label: string; active: boolean }[];
}) {
  const router = useRouter();
  const [message, setMessage] = useState('');

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const res = await fetch('/api/admin/venues', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: String(fd.get('slug')),
        label: String(fd.get('label')),
      }),
    });
    setMessage(res.ok ? 'Venue created.' : 'Unable to create venue.');
    if (res.ok) {
      e.currentTarget.reset();
      router.refresh();
    }
  }

  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      <section className="saff-card">
        <h2 style={{ marginTop: 0 }}>Venues</h2>
        <ul>
          {venues.map((v) => (
            <li key={v.id}>
              {v.label} (<code>{v.slug}</code>) — poster:{' '}
              <a href={`/check-in/v/${v.slug}`}>/check-in/v/{v.slug}</a>
            </li>
          ))}
        </ul>
      </section>
      <section className="saff-card">
        <h2 style={{ marginTop: 0 }}>Add venue</h2>
        <form onSubmit={onSubmit} style={{ display: 'grid', gap: '0.75rem', maxWidth: 420 }}>
          <label>
            Slug
            <input className="saff-input" name="slug" pattern="[a-z0-9-]+" required />
          </label>
          <label>
            Label
            <input className="saff-input" name="label" required />
          </label>
          <button className="saff-btn" type="submit">
            Create
          </button>
        </form>
        <p role="status">{message}</p>
      </section>
    </div>
  );
}
