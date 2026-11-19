'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

type Run = {
  id: string;
  status: string;
  startedAt: string;
  finishedAt: string | null;
  rowCount: number | null;
  added: number | null;
  transferred: number | null;
  deactivated: number | null;
  errorCount: number | null;
  errors?: { row: number; reason: string }[];
} | null;

export function AdminRosterClient({ last }: { last: Run }) {
  const router = useRouter();
  const [message, setMessage] = useState('');
  const [proposed, setProposed] = useState<{
    added: number;
    transferred: number;
    deactivated: number;
    rowCount: number;
  } | null>(null);

  async function sync(apply: boolean) {
    setMessage('');
    const res = await fetch('/api/admin/roster/sync', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apply }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage('Sync failed.');
      return;
    }
    setProposed(data.proposed);
    setMessage(
      apply
        ? `Applied (${data.run.status}).`
        : `Review ready (${data.run.status}). No AIMS IDs are shown.`,
    );
    router.refresh();
  }

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <section className="saff-card">
        <h2 style={{ marginTop: 0 }}>Last sync</h2>
        {last ? (
          <ul>
            <li>Status: {last.status}</li>
            <li>Started: {new Date(last.startedAt).toLocaleString('en-GB')}</li>
            <li>Rows: {last.rowCount ?? '—'}</li>
            <li>
              Added {last.added ?? '—'} · Transferred {last.transferred ?? '—'} · Deactivated{' '}
              {last.deactivated ?? '—'}
            </li>
            <li>Errors: {last.errorCount ?? 0}</li>
          </ul>
        ) : (
          <p className="saff-muted">No sync runs yet. Local seed roster is active.</p>
        )}
        {last?.errors?.length ? (
          <ul>
            {last.errors.map((e) => (
              <li key={`${e.row}-${e.reason}`}>
                Row {e.row}: {e.reason}
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="saff-card">
        <h2 style={{ marginTop: 0 }}>Run sync</h2>
        <p className="saff-muted">
          Development uses <code>config/members.example.csv</code>. Production reads Google Sheets
          read-only.
        </p>
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button type="button" className="saff-btn saff-btn-secondary" onClick={() => sync(false)}>
            Propose changes
          </button>
          <button type="button" className="saff-btn" onClick={() => sync(true)}>
            Apply snapshot
          </button>
        </div>
        {proposed && (
          <p style={{ marginTop: '0.75rem' }}>
            Proposed aggregates — rows {proposed.rowCount}, added {proposed.added}, transferred{' '}
            {proposed.transferred}, deactivated {proposed.deactivated}.
          </p>
        )}
        <p role="status">{message}</p>
      </section>
    </div>
  );
}
