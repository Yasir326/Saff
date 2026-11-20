'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BadgeUnlockQueue } from './BadgeUnlockModal';
import { badgeCatalog, type BadgeDefinition, type BadgeKey } from './badgeCatalog';

type Progress = {
  year: number;
  days: number;
  fajr: number;
  zuhr: number;
  asr: number;
  maghrib: number;
  isha: number;
  week: number;
  month: number;
  badgeCount: number;
};

type PrayerLine = { prayer: string; label: string; time: string; opensAt?: string; closesAt?: string };

type Context = {
  venueId: string;
  venueLabel: string;
  presenceToken: string | null;
  available: boolean;
  prayers: PrayerLine[];
  credits: number;
  message: string | null;
};

type CheckinResponse =
  | { status: 'unavailable'; message: string }
  | { verified: false; status: 'verification_required' | 'submitted' }
  | {
      verified: true;
      status: 'checked_in' | 'already_recorded' | 'voided_contact_organiser';
      progress?: Progress;
      newBadges: BadgeKey[];
      celebrationsEnabled: boolean;
      labels?: string[];
      creditsAdded?: number;
    };

export function CheckInForm({
  venueSlug,
  allowLocalVerify = false,
  presenceToken,
}: {
  venueSlug: string;
  allowLocalVerify?: boolean;
  presenceToken?: string;
}) {
  const [context, setContext] = useState<Context | null>(null);
  const [aimsId, setAimsId] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [needsVerify, setNeedsVerify] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [unlocked, setUnlocked] = useState<BadgeDefinition[]>([]);

  const loadContext = useCallback(async () => {
    const query = presenceToken
      ? `t=${encodeURIComponent(presenceToken)}`
      : `venue=${encodeURIComponent(venueSlug)}`;
    const response = await fetch(`/api/check-in/context?${query}`, {
      cache: 'no-store',
    });
    if (!response.ok) throw new Error('context');
    const data = (await response.json()) as Context;
    setContext(data);
    setMessage((current) =>
      current.startsWith('Check-in is currently unavailable') ? '' : current,
    );
  }, [presenceToken, venueSlug]);

  useEffect(() => {
    let ignore = false;
    const kick = window.setTimeout(() => {
      void loadContext().catch(() => {
        if (!ignore) setMessage('Unable to load the prayer timetable.');
      });
    }, 0);
    const timer = window.setInterval(() => {
      void loadContext().catch(() => undefined);
    }, 60_000);
    return () => {
      ignore = true;
      window.clearTimeout(kick);
      window.clearInterval(timer);
    };
  }, [loadContext]);

  async function submitCheckIn(id: string, token: string, venueId: string) {
    const response = await fetch('/api/check-in', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aimsId: id.trim(), venueId, presenceToken: token }),
    });
    if (!response.ok) throw new Error('Unable to check in.');
    const data = (await response.json()) as CheckinResponse;
    if (data.status === 'unavailable') {
      setNeedsVerify(false);
      setMessage(data.message);
      await loadContext();
      return;
    }
    if (!('verified' in data) || !data.verified) {
      setNeedsVerify(data.status === 'verification_required');
      setMessage(
        data.status === 'verification_required'
          ? 'This device is not verified yet. An AIMS ID on its own is not accepted.'
          : 'Submission received. Verify your device to see personal progress.',
      );
      return;
    }
    setNeedsVerify(false);
    setProgress(data.progress ?? null);
    setAimsId('');
    const recorded = data.labels?.join(' and ') || 'this Salat';
    if (data.status === 'already_recorded') {
      setMessage(`Already checked in for ${recorded}.`);
      return;
    }
    if (data.status === 'voided_contact_organiser') {
      setMessage('Please speak with the organiser about your check-in.');
      return;
    }
    const credits = data.creditsAdded ?? 1;
    setMessage(
      credits > 1
        ? `Check-in successful. ${recorded} recorded (${credits} Salat).`
        : `Check-in successful. ${recorded} recorded.`,
    );
    if (data.celebrationsEnabled) {
      setUnlocked(
        [...new Set(data.newBadges)]
          .filter((key) => Object.hasOwn(badgeCatalog, key))
          .map((key) => badgeCatalog[key]),
      );
    }
  }

  async function checkIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!context?.presenceToken || !context.available) {
      setMessage(
        context?.available
          ? "Use the organiser's session QR to record this check-in."
          : (context?.message ?? 'Check-in is currently unavailable.'),
      );
      return;
    }
    setBusy(true);
    setProgress(null);
    setUnlocked([]);
    setNeedsVerify(false);
    setMessage('');
    try {
      await submitCheckIn(aimsId, context.presenceToken, context.venueId);
    } catch {
      setMessage('Unable to check in. Please try again or speak with an organiser.');
    } finally {
      setBusy(false);
    }
  }

  async function verifyLocally() {
    if (busy || !aimsId.trim() || !context?.presenceToken) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/dev/enrol', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ aimsId: aimsId.trim() }),
      });
      if (!response.ok) {
        setMessage('Unable to verify this AIMS on the local demo roster. Try 000001.');
        return;
      }
      setNeedsVerify(false);
      await submitCheckIn(aimsId, context.presenceToken, context.venueId);
    } catch {
      setMessage('Unable to verify this device. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const heading = !context
    ? 'Loading prayer time…'
    : context.available
      ? `${context.venueLabel} · ${context.prayers.map((prayer) => prayer.label).join(' and ')}`
      : context.venueLabel;

  return (
    <section className="saff-card" style={{ maxWidth: 480 }}>
      <h1 style={{ marginTop: 0, fontSize: '1.45rem' }}>{heading}</h1>
      {context?.available ? (
        <p className="saff-muted" style={{ marginTop: 0 }}>
          {context.prayers[0]?.opensAt
            ? `This check-in counts as ${context.prayers.map((prayer) => prayer.label).join(' and ')}, the closest prayer at ${context.prayers[0].time}.`
            : `Congregational time ${context.prayers[0]?.time}. One check-in records ${context.credits} Salat.`}
        </p>
      ) : (
        <p className="saff-muted" style={{ marginTop: 0 }}>
          {context?.message ?? 'Checking the timetable…'}
        </p>
      )}
      {context?.available && !context.presenceToken ? (
        <p>This page shows the prayer time. Check-in starts from the code displayed by the organiser in the mosque.</p>
      ) : null}
      <form onSubmit={checkIn} style={{ display: 'grid', gap: '0.85rem' }}>
        <label htmlFor="aims" style={{ fontWeight: 600 }}>
          AIMS ID
        </label>
        <input
          id="aims"
          className="saff-input"
          name="aims"
          value={aimsId}
          onChange={(e) => {
            setAimsId(e.target.value);
            setProgress(null);
          }}
          inputMode="numeric"
          autoComplete="off"
          type="text"
          pattern="[0-9]{1,32}"
          maxLength={32}
          required
          disabled={busy}
        />
        <button className="saff-btn" type="submit" disabled={busy}>
          {busy ? 'Checking in…' : 'Check in'}
        </button>
      </form>
      <p role="status" aria-live="polite" style={{ minHeight: '1.5rem' }}>
        {message}
      </p>
      {needsVerify && (
        <div style={{ display: 'grid', gap: '0.75rem' }}>
          {allowLocalVerify && (
            <>
              <button type="button" className="saff-btn" onClick={verifyLocally} disabled={busy}>
                Verify this device and check in
              </button>
              <p className="saff-muted" style={{ margin: 0, fontSize: '0.9rem' }}>
                Local demo only. Seeded AIMS IDs are 000001–000011.
              </p>
            </>
          )}
          <a href="/me/enrol">I already have an enrolment code</a>
        </div>
      )}
      {progress && (
        <div aria-label="Your private attendance summary" style={{ marginTop: '0.5rem' }}>
          <h2 style={{ fontSize: '1.15rem', marginBottom: '0.35rem' }}>
            {progress.year} Salat this Khuddam year
          </h2>
          <p className="saff-muted" style={{ margin: '0.25rem 0' }}>
            {progress.days} prayer days
          </p>
          <p className="saff-muted" style={{ margin: '0.25rem 0' }}>
            Fajr {progress.fajr} · Zuhr {progress.zuhr} · Asr {progress.asr} · Maghrib {progress.maghrib} ·
            Isha {progress.isha}
          </p>
          <p className="saff-muted" style={{ margin: '0.25rem 0' }}>
            This week: {progress.week} · This month: {progress.month}
          </p>
          <p className="saff-muted" style={{ margin: '0.25rem 0' }}>
            {progress.badgeCount} badges earned
          </p>
          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.75rem' }}>
            <a className="saff-btn saff-btn-secondary" href="/me/badges" style={{ textDecoration: 'none' }}>
              My badges
            </a>
            <button type="button" className="saff-btn saff-btn-secondary" onClick={() => setProgress(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}
      {unlocked.length > 0 && (
        <BadgeUnlockQueue
          key={unlocked.map((badge) => badge.key).join(':')}
          badges={unlocked}
          onComplete={() => setUnlocked([])}
        />
      )}
    </section>
  );
}
