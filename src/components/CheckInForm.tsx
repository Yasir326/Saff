'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BadgeUnlockQueue } from './BadgeUnlockModal';
import { badgeCatalog, type BadgeDefinition, type BadgeKey } from './badgeCatalog';
import { CheckInSuccess } from './CheckInSuccess';
import styles from './CheckInForm.module.css';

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
  selfReported?: boolean;
  available: boolean;
  prayers: PrayerLine[];
  credits: number;
  message: string | null;
};

type CheckinResponse =
  | { status: 'unavailable'; message: string }
  | { status: 'outside_region'; labels?: string[]; prayers?: string[] }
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
  standby,
  initialAimsId = '',
}: {
  venueSlug: string;
  allowLocalVerify?: boolean;
  presenceToken?: string;
  /** Closest prayer shown before a mosque QR is opened. It does not record attendance. */
  standby?: { labels: string[]; message: string | null };
  initialAimsId?: string;
}) {
  const [context, setContext] = useState<Context | null>(
    standby
      ? {
          venueId: '',
          venueLabel: '',
          presenceToken: null,
          selfReported: true,
          available: standby.labels.length > 0,
          prayers: standby.labels.map((label) => ({ prayer: label, label, time: '' })),
          credits: standby.labels.length,
          message: standby.message,
        }
      : null,
  );
  const [aimsId, setAimsId] = useState(initialAimsId);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [needsVerify, setNeedsVerify] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [unlocked, setUnlocked] = useState<BadgeDefinition[]>([]);
  const [success, setSuccess] = useState<{ prayers: string[]; total: number; badges: BadgeDefinition[]; visitor: boolean } | null>(null);

  const loadContext = useCallback(async () => {
    const params = new URLSearchParams();
    if (presenceToken) params.set('t', presenceToken);
    else if (venueSlug) params.set('venue', venueSlug);
    const query = params.toString();
    const response = await fetch(`/api/check-in/context${query ? `?${query}` : ''}`, {
      cache: 'no-store',
    });
    if (!response.ok) throw new Error('context');
    const data = (await response.json()) as Context;
    setContext(data);
    setMessage((current) =>
      current.startsWith('Check-in is currently unavailable') ? '' : current,
    );
  }, [presenceToken, venueSlug]);

  const standbyKey = standby ? `${standby.labels.join('|')}|${standby.message ?? ''}` : '';

  useEffect(() => {
    if (!presenceToken && standbyKey) return;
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
  }, [loadContext, presenceToken, standbyKey]);

  async function submitCheckIn(id: string, token: string | null, venueId: string) {
    const selfReported = !token;
    const response = await fetch(selfReported ? '/api/check-in/self-reported' : '/api/check-in', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(
        selfReported ? { aimsId: id.trim(), venueId } : { aimsId: id.trim(), venueId, presenceToken: token },
      ),
    });
    if (!response.ok) throw new Error('Unable to check in.');
    const data = (await response.json()) as CheckinResponse;
    if (data.status === 'unavailable') {
      setNeedsVerify(false);
      setMessage(data.message);
      await loadContext();
      return;
    }
    if (data.status === 'outside_region') {
      const recorded = data.labels?.length ? data.labels : ['this Salat'];
      setNeedsVerify(false);
      setProgress(null);
      setUnlocked([]);
      setAimsId('');
      setMessage('Well done for checking in.');
      setSuccess({ prayers: recorded, total: 0, badges: [], visitor: true });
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
    const recorded = data.labels?.length ? data.labels : ['this Salat'];
    if (data.status === 'already_recorded') {
      setSuccess(null);
      setUnlocked([]);
      setMessage(`Already checked in for ${recorded.join(' and ')}.`);
      return;
    }
    if (data.status === 'voided_contact_organiser') {
      setMessage('Please speak with the organiser about your check-in.');
      return;
    }
    const badges = data.celebrationsEnabled
      ? [...new Set(data.newBadges)].filter((key) => Object.hasOwn(badgeCatalog, key)).map((key) => badgeCatalog[key])
      : [];
    setMessage(`${recorded.join(' and ')} recorded.`);
    setSuccess({ prayers: recorded, total: data.progress?.year ?? 0, badges, visitor: false });
  }

  async function checkIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if ((!context?.presenceToken && !context?.selfReported) || !context.available) {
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

  const prayerLabel = context?.available
    ? context.prayers.map((prayer) => prayer.label).join(' and ')
    : null;

  return (
    <section className={styles.wrap}>
      <h1 className={styles.title}>Enter AIMS ID</h1>
      <form onSubmit={checkIn}>
        <div className={styles.panel}>
          <p className={styles.prayer}>
            {prayerLabel ? `Check in · ${prayerLabel}` : (context?.message ?? 'Checking the prayer…')}
          </p>
          <label className={styles.label} htmlFor="aims">
            AIMS ID
          </label>
          <input
            id="aims"
            className={styles.input}
            name="aims"
            value={aimsId}
            placeholder="Enter your AIMS ID"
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
          <button className={styles.button} type="submit" disabled={busy}>
            {busy ? 'Confirming…' : 'Confirm attendance'}
          </button>
        </div>
      </form>
      {context && !context.selfReported && !context.presenceToken && !message ? (
        <p className={`${styles.hint} saff-muted`}>Scan the organiser&apos;s session QR in the mosque to record it.</p>
      ) : null}
      <p className={styles.status} role="status" aria-live="polite">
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
        <div className={styles.progress} aria-label="Your private attendance summary">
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
          <div className={styles.actions}>
            <a className="saff-btn saff-btn-secondary" href="/me/badges" style={{ textDecoration: 'none' }}>
              My badges
            </a>
            <button type="button" className="saff-btn saff-btn-secondary" onClick={() => setProgress(null)}>
              Dismiss
            </button>
          </div>
        </div>
      )}
      {success && (
        <CheckInSuccess
          prayers={success.prayers}
          total={success.total}
          visitor={success.visitor}
          onDone={() => {
            const badges = success.badges;
            setSuccess(null);
            setUnlocked(badges);
          }}
        />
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
