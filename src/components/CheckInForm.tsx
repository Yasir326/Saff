'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { QIADATS, type QiadatSlug } from '@/lib/qiadats';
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
  presenceToken,
  standby,
}: {
  venueSlug: string;
  allowLocalVerify?: boolean;
  presenceToken?: string;
  /** Closest prayer shown before a mosque QR is opened. It does not record attendance. */
  standby?: { labels: string[]; message: string | null };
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
  const [registered, setRegistered] = useState<boolean | null>(null);
  const [qiadat, setQiadat] = useState<QiadatSlug>(QIADATS[0]?.slug ?? 'manchester-west');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [progress, setProgress] = useState<Progress | null>(null);
  const [unlocked, setUnlocked] = useState<BadgeDefinition[]>([]);
  const [success, setSuccess] = useState<{ prayers: string[]; total: number; badges: BadgeDefinition[]; visitor: boolean } | null>(null);

  const loadProfile = useCallback(async () => {
    const response = await fetch('/api/me/profile', { credentials: 'same-origin', cache: 'no-store' });
    setRegistered(response.ok);
  }, []);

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
    let ignore = false;
    const kick = window.setTimeout(() => {
      void loadProfile()
        .then(() => undefined)
        .catch(() => {
          if (!ignore) setRegistered(false);
        });
    }, 0);
    return () => {
      ignore = true;
      window.clearTimeout(kick);
    };
  }, [loadProfile]);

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

  async function submitCheckIn(token: string | null, venueId: string) {
    const selfReported = !token;
    const response = await fetch(selfReported ? '/api/check-in/self-reported' : '/api/check-in', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(selfReported ? { venueId } : { venueId, presenceToken: token }),
    });
    if (response.status === 401) {
      setRegistered(false);
      setMessage('Register or recover your Saff profile to check in.');
      return;
    }
    if (!response.ok) throw new Error('Unable to check in.');
    const data = (await response.json()) as CheckinResponse;
    if (data.status === 'unavailable') {
      setMessage(data.message);
      await loadContext();
      return;
    }
    if (!('verified' in data) || !data.verified) {
      setMessage('Unable to check in. Please try again.');
      return;
    }
    setProgress(data.progress ?? null);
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
    if (busy || registered !== true) return;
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
    setMessage('');
    try {
      await submitCheckIn(context.presenceToken, context.venueId);
    } catch {
      setMessage('Unable to check in. Please try again or speak with an organiser.');
    } finally {
      setBusy(false);
    }
  }

  async function createProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/me/register', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qiadat, cohort: 'khadim' }),
      });
      if (response.status === 503) {
        setMessage('Self-registration is not enabled yet.');
        return;
      }
      if (!response.ok) {
        setMessage('Unable to create your profile. Please try again.');
        return;
      }
      setRegistered(true);
    } catch {
      setMessage('Unable to create your profile. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const prayerLabel = context?.available
    ? context.prayers.map((prayer) => prayer.label).join(' and ')
    : null;

  if (registered === false) {
    return (
      <section className={styles.wrap}>
        <h1 className={styles.title}>Almost ready</h1>
        <form onSubmit={createProfile}>
          <div className={styles.panel}>
            <p className={styles.prayer}>
              {context?.venueLabel ? `Mosque · ${context.venueLabel}` : prayerLabel ? `Ready · ${prayerLabel}` : 'Create your profile'}
            </p>
            <p className="saff-muted" style={{ margin: 0 }}>
              Choose your Qiadat once. This is separate from the mosque you just selected. Your Saff ID is created automatically.
            </p>
            <label className={styles.label} htmlFor="qiadat">
              Your Qiadat
            </label>
            <select
              id="qiadat"
              className={styles.input}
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
            <button className={styles.button} type="submit" disabled={busy}>
              {busy ? 'Creating…' : 'Create profile and continue'}
            </button>
          </div>
        </form>
        <p className={styles.status} role="status" aria-live="polite">
          {message}
        </p>
      </section>
    );
  }

  return (
    <section className={styles.wrap}>
      <h1 className={styles.title}>Confirm attendance</h1>
      <form onSubmit={checkIn}>
        <div className={styles.panel}>
          <p className={styles.prayer}>
            {prayerLabel ? `Check in · ${prayerLabel}` : (context?.message ?? 'Checking the prayer…')}
          </p>
          <button className={styles.button} type="submit" disabled={busy || registered !== true}>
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
