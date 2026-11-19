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
  requiresApproval?: boolean;
} | null;

export function AdminRosterClient({ last }: { last: Run }) {
  const router = useRouter();
  const [message, setMessage] = useState('');
  const [reviewId, setReviewId] = useState<string | null>(null);
  const [needsApproval, setNeedsApproval] = useState(false);
  const [proposed, setProposed] = useState<{
    added: number;
    transferred: number;
    deactivated: number;
    rowCount: number;
  } | null>(null);

  async function propose() {
    setMessage('');
    const res = await fetch('/api/admin/roster/sync', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apply: false }),
    });
    const data = await res.json();
    if (!res.ok) {
      setMessage('Sync failed.');
      return;
    }
    setProposed(data.proposed);
    setReviewId(data.proposed?.runId ?? null);
    setNeedsApproval(Boolean(data.proposed?.requiresApproval));
    setMessage(
      data.run?.status === 'review'
        ? 'Review ready. No AIMS IDs are shown.'
        : 'Sync did not produce a review. Existing memberships are unchanged.',
    );
    router.refresh();
  }

  async function applyReviewed() {
    if (!reviewId) return;
    setMessage('');
    const res = await fetch('/api/admin/roster/sync', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ apply: true, approve: true, runId: reviewId }),
    });
    const data = await res.json();
    if (!res.ok || data.run?.status !== 'applied') {
      setMessage('This review could not be applied. Prepare a new review.');
      return;
    }
    setMessage('Applied the reviewed snapshot.');
    setReviewId(null);
    router.refresh();
  }

  return (
    <div style={{ display: 'grid', gap: '1rem' }}>
      <section className="saff-card">
        <h2 style={{ marginTop: 0 }}>Last successful sync</h2>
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
          <p className="saff-muted">No successful sync yet. Check-in stays on the last approved roster.</p>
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
          Synthetic mode reads <code>config/members.example.csv</code>. Postgres mode reads the private
          Google Sheet and does not fall back to the example file.
        </p>
        <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
          <button type="button" className="saff-btn saff-btn-secondary" onClick={() => propose()}>
            Prepare review
          </button>
          <button type="button" className="saff-btn" onClick={() => applyReviewed()} disabled={!reviewId}>
            Apply reviewed snapshot
          </button>
        </div>
        {proposed && (
          <p style={{ marginTop: '0.75rem' }}>
            Proposed aggregates — rows {proposed.rowCount}, added {proposed.added}, transferred{' '}
            {proposed.transferred}, deactivated {proposed.deactivated}.
            {needsApproval ? ' This change needs explicit approval.' : ''}
          </p>
        )}
        <p role="status">{message}</p>
      </section>
    </div>
  );
}
