'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

type SessionRow = {
  id: string;
  title: string;
  venueLabel: string;
  venueSlug: string;
  kind: string;
  prayer: string | null;
  prayerDate: string | null;
  status: string;
  opensAt: string;
  closesAt: string;
  aggregateCredits: number;
};

export function AdminEventsClient({
  sessions,
  venues,
}: {
  sessions: SessionRow[];
  venues: { id: string; slug: string; label: string }[];
}) {
  const router = useRouter();
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [enrolAims, setEnrolAims] = useState('');
  const [enrolToken, setEnrolToken] = useState<string | null>(null);
  const [message, setMessage] = useState('');

  async function openClose(id: string, action: 'open' | 'close') {
    setMessage('');
    const res = await fetch(`/api/admin/sessions/${id}/${action}`, {
      method: 'POST',
      credentials: 'same-origin',
    });
    setMessage(res.ok ? `Session ${action}ed.` : 'Unable to update session.');
    router.refresh();
  }

  async function showQr(id: string) {
    setMessage('');
    const res = await fetch(`/api/admin/sessions/${id}/qr`, {
      method: 'POST',
      credentials: 'same-origin',
    });
    if (!res.ok) {
      setMessage('Unable to generate QR.');
      return;
    }
    const data = (await res.json()) as { svg: string; url: string };
    setQrSvg(data.svg);
    setQrUrl(data.url);
  }

  async function createSession(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMessage('');
    const formData = new FormData(e.currentTarget);
    const body = {
      venueId: String(formData.get('venueId')),
      eventKind: 'prayer',
      title: String(formData.get('title')),
      sessionKind: 'salat',
      prayer: String(formData.get('prayer')),
      startsAt: new Date(String(formData.get('startsAt'))).toISOString(),
      endsAt: new Date(String(formData.get('endsAt'))).toISOString(),
    };
    const res = await fetch('/api/admin/events', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    setMessage(res.ok ? 'Session created (draft).' : 'Unable to create session.');
    router.refresh();
  }

  async function issueEnrolment(e: FormEvent) {
    e.preventDefault();
    setEnrolToken(null);
    const res = await fetch('/api/admin/enrolment', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aimsId: enrolAims.trim() }),
    });
    const data = (await res.json()) as { issued?: boolean; token?: string };
    if (data.issued && data.token) {
      setEnrolToken(data.token);
      setMessage('Enrolment token issued. Share privately with the member.');
    } else {
      setMessage('Unable to issue enrolment (generic response).');
    }
  }

  return (
    <div style={{ display: 'grid', gap: '1.5rem' }}>
      <section className="saff-card">
        <h2 style={{ marginTop: 0 }}>Create Salat session</h2>
        <form onSubmit={createSession} style={{ display: 'grid', gap: '0.75rem', maxWidth: 480 }}>
          <label>
            Venue
            <select className="saff-input" name="venueId" required defaultValue={venues[0]?.id}>
              {venues.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Title
            <input className="saff-input" name="title" required defaultValue="Congregational Salat" />
          </label>
          <label>
            Prayer
            <select className="saff-input" name="prayer" defaultValue="isha">
              <option value="fajr">Fajr</option>
              <option value="zuhr">Zuhr</option>
              <option value="asr">Asr</option>
              <option value="maghrib">Maghrib</option>
              <option value="isha">Isha</option>
            </select>
          </label>
          <label>
            Starts
            <input
              className="saff-input"
              type="datetime-local"
              name="startsAt"
              required
              defaultValue={new Date(Date.now() + 5 * 60_000).toISOString().slice(0, 16)}
            />
          </label>
          <label>
            Ends
            <input
              className="saff-input"
              type="datetime-local"
              name="endsAt"
              required
              defaultValue={new Date(Date.now() + 45 * 60_000).toISOString().slice(0, 16)}
            />
          </label>
          <button className="saff-btn" type="submit">
            Create draft
          </button>
        </form>
      </section>

      <section className="saff-card">
        <h2 style={{ marginTop: 0 }}>Sessions</h2>
        <div style={{ overflowX: 'auto' }}>
          <table className="saff-table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Venue</th>
                <th>Status</th>
                <th>Credits</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id}>
                  <td>
                    {s.title}
                    {s.prayer ? ` · ${s.prayer}` : ''}
                  </td>
                  <td>{s.venueLabel}</td>
                  <td>{s.status}</td>
                  <td>{s.aggregateCredits}</td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                      <button type="button" className="saff-btn saff-btn-secondary" onClick={() => openClose(s.id, 'open')}>
                        Open
                      </button>
                      <button type="button" className="saff-btn saff-btn-secondary" onClick={() => openClose(s.id, 'close')}>
                        Close
                      </button>
                      <button type="button" className="saff-btn saff-btn-secondary" onClick={() => showQr(s.id)}>
                        QR
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {qrSvg && (
        <section className="saff-card" style={{ textAlign: 'center' }}>
          <h2 style={{ marginTop: 0 }}>Dynamic check-in QR</h2>
          <div dangerouslySetInnerHTML={{ __html: qrSvg }} />
          {qrUrl && (
            <p className="saff-muted" style={{ wordBreak: 'break-all', fontSize: '0.85rem' }}>
              {qrUrl}
            </p>
          )}
          <p className="saff-muted">Short-lived presence token. Refresh regularly on the display.</p>
        </section>
      )}

      <section className="saff-card">
        <h2 style={{ marginTop: 0 }}>Assisted enrolment</h2>
        <p className="saff-muted">Verify identity in person first. Do not store names here.</p>
        <form onSubmit={issueEnrolment} style={{ display: 'grid', gap: '0.75rem', maxWidth: 360 }}>
          <label>
            AIMS ID
            <input
              className="saff-input"
              value={enrolAims}
              onChange={(e) => setEnrolAims(e.target.value)}
              inputMode="numeric"
              autoComplete="off"
              required
            />
          </label>
          <button className="saff-btn" type="submit">
            Issue enrolment token
          </button>
        </form>
        {enrolToken && (
          <p style={{ marginTop: '0.75rem', wordBreak: 'break-all' }}>
            Token: <code>{enrolToken}</code>
            <br />
            Claim URL: <code>/me/enrol?token=…</code>
          </p>
        )}
      </section>

      <p role="status" aria-live="polite">
        {message}
      </p>
    </div>
  );
}
