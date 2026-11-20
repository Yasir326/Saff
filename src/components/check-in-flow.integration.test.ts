/**
 * @vitest-environment happy-dom
 */
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function loadLocalEnv() {
  if (process.env.DATABASE_URL) return;
  const text = readFileSync(new URL('../../.env.local', import.meta.url), 'utf8');
  for (const line of text.split('\n')) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!match || process.env[match[1]]) continue;
    process.env[match[1]] = match[2].replace(/^"|"$/g, '');
  }
}

loadLocalEnv();
process.env.SAFF_DATA_MODE = 'postgres';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

async function waitFor(read: () => string | null | undefined) {
  const started = Date.now();
  while (Date.now() - started < 4000) {
    const value = read();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out. Page text: ${document.body.textContent}`);
}

function setInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('postgres check-in journey', () => {
  let root: Root | undefined;

  beforeEach(() => {
    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = undefined;
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  it('persists the closest prayer, plays the success animation, and unlocks First Step once', async () => {
    const { digestAimsHex } = await import('@/lib/aims');
    const { getAimsHmacKey } = await import('@/lib/config');
    const { issuePresenceToken } = await import('@/lib/presence');
    const { performCheckin } = await import('@/lib/services/checkin');
    const { londonDateString } = await import('@/lib/periods');
    const { defaultTimetable, resolveCheckIn } = await import('@/lib/timetable');
    const { insertEventSession, insertVenue, setSessionStatus, sqlQuery, withTransaction } = await import('@/lib/store/sql');
    const { CheckInForm } = await import('./CheckInForm');

    const { secret, version } = getAimsHmacKey();
    const aimsId = String(800000 + Math.floor(Math.random() * 100000));
    const digest = digestAimsHex(aimsId, secret, version);
    const now = new Date();
    let failure: unknown;

    await expect(
      withTransaction(async () => {
        try {
          const member = await sqlQuery(
            `INSERT INTO saff_private.members (aims_digest, key_version) VALUES (decode($1, 'hex'), $2) RETURNING id`,
            [digest, version],
          );
          const memberId = String(member.rows[0].id);
          await sqlQuery(
            `INSERT INTO saff_private.memberships (member_id, qiadat, effective_from)
             VALUES ($1, 'blackburn', now() - interval '2 days')`,
            [memberId],
          );
          const venue = await insertVenue(`zz-checkin-${randomUUID().slice(0, 8)}`, 'Synthetic test mosque', defaultTimetable('pending'));
          const slots = defaultTimetable(venue.id).map((slot, index) => ({ ...slot, id: `slot-${index}` }));
          const detection = resolveCheckIn(slots, venue.id, now);
          if (!detection.available) throw new Error('timetable missing');
          const session = await insertEventSession({
            venueId: venue.id,
            eventKind: 'prayer',
            title: 'Synthetic prayer',
            sessionKind: 'salat',
            prayer: detection.slots[0].prayer,
            prayerDate: londonDateString(now),
            startsAt: now,
            endsAt: new Date(now.getTime() + 30 * 60_000),
            opensAt: new Date(now.getTime() - 60_000),
            closesAt: new Date(now.getTime() + 60 * 60_000),
          });
          await setSessionStatus(session.sessionId, 'open');
          const { token } = issuePresenceToken({ venueId: venue.id, sessionId: session.sessionId, ttlSeconds: 600 });

          const unknownAims = String(700000 + Math.floor(Math.random() * 100000));
          const denied = await performCheckin({
            aimsId: unknownAims,
            venueId: venue.id,
            presenceToken: token,
            verifiedMemberId: null,
            now,
          });
          expect(denied).toMatchObject({
            status: 'outside_region',
            labels: detection.slots.map((slot) => slot.displayLabel),
          });
          const unknownMember = await sqlQuery(
            `SELECT count(*)::int AS count FROM saff_private.members WHERE aims_digest = decode($1, 'hex')`,
            [digestAimsHex(unknownAims, secret, version)],
          );
          expect(unknownMember.rows[0].count).toBe(0);

          const recorded = await performCheckin({
            aimsId,
            venueId: venue.id,
            presenceToken: token,
            verifiedMemberId: null,
            now,
          });
          expect(recorded).toMatchObject({
            verified: true,
            status: 'checked_in',
            prayers: detection.slots.map((slot) => slot.prayer),
            labels: detection.slots.map((slot) => slot.displayLabel),
          });
          if (!('newBadges' in recorded)) throw new Error('missing badges');
          expect(recorded.newBadges).toContain('first_step');
          expect(recorded.creditsAdded).toBe(detection.slots.length);

          const rows = await sqlQuery(
            `SELECT count(*)::int AS count FROM saff_private.attendance WHERE member_id = $1 AND status = 'present'`,
            [memberId],
          );
          expect(rows.rows[0].count).toBe(detection.slots.length);
          const badges = await sqlQuery(
            `SELECT badge_code FROM saff_private.member_badges WHERE member_id = $1 AND revoked_at IS NULL`,
            [memberId],
          );
          expect(badges.rows.map((row) => String(row.badge_code))).toContain('first_step');

          const repeat = await performCheckin({
            aimsId,
            venueId: venue.id,
            presenceToken: token,
            verifiedMemberId: memberId,
            now,
          });
          expect(repeat).toMatchObject({ verified: true, status: 'already_recorded', newBadges: [], creditsAdded: 0 });
          const after = await sqlQuery(
            `SELECT count(*)::int AS count FROM saff_private.attendance WHERE member_id = $1`,
            [memberId],
          );
          expect(after.rows[0].count).toBe(detection.slots.length);

          const context = {
            venueId: venue.id,
            venueLabel: venue.label,
            presenceToken: token,
            available: true,
            prayers: detection.slots.map((slot) => ({ prayer: slot.prayer, label: slot.displayLabel, time: slot.time })),
            credits: detection.credits,
            message: null,
          };
          let posts = 0;
          vi.stubGlobal('fetch', vi.fn(async (url: string) => {
            if (String(url).includes('/api/check-in/context')) return Response.json(context);
            posts += 1;
            return Response.json(posts === 1 ? recorded : repeat);
          }));

          const mount = document.createElement('div');
          document.body.append(mount);
          root = createRoot(mount);
          await act(async () => {
            root?.render(createElement(CheckInForm, { venueSlug: venue.slug, presenceToken: token }));
          });
          await waitFor(() => document.querySelector<HTMLInputElement>('#aims')?.id);
          await act(async () => setInput(document.querySelector<HTMLInputElement>('#aims')!, aimsId));
          await act(async () => {
            [...document.querySelectorAll('button')].find((button) => button.textContent === 'Confirm attendance')?.click();
          });
          await waitFor(() => (document.body.textContent?.includes('Check-in recorded') ? 'recorded' : null));
          expect(document.querySelector('.check-in-success')).toBeTruthy();
          expect(document.body.textContent).toContain(recorded.labels.join(' and '));
          expect(document.body.textContent).toContain(`${recorded.progress.year} Salat this Khuddam year`);
          expect(document.body.textContent).not.toContain('First Step');

          await act(async () => {
            [...document.querySelectorAll('button')].find((button) => button.textContent === 'Continue')?.click();
          });
          await waitFor(() => (document.body.textContent?.includes('First Step') ? 'badge' : null));
          expect(document.querySelector('img')?.getAttribute('src')).toBe('/badges/first_step.png');
          expect(document.body.textContent).toContain('Achievement unlocked');

          await act(async () => {
            [...document.querySelectorAll('button')].find((button) => button.textContent?.startsWith('Done'))?.click();
          });
          expect(document.body.textContent).not.toContain('Achievement unlocked');

          await act(async () => setInput(document.querySelector<HTMLInputElement>('#aims')!, aimsId));
          await act(async () => {
            [...document.querySelectorAll('button')].find((button) => button.textContent === 'Confirm attendance')?.click();
          });
          await waitFor(() => (document.body.textContent?.includes('Already checked in') ? 'duplicate' : null));
          expect(document.querySelector('.check-in-success')).toBeNull();
          expect(document.body.textContent).not.toContain('Achievement unlocked');
          await act(async () => {
            root?.unmount();
          });
          root = undefined;
          mount.remove();
        } catch (error) {
          failure = error;
        }
        throw new Error('rollback-test');
      }),
    ).rejects.toThrow('rollback-test');

    if (failure) throw failure;
    const leftover = await (await import('@/lib/store/postgres')).getPool().query(
      `SELECT 1 FROM saff_private.members WHERE aims_digest = decode($1, 'hex')`,
      [digest],
    );
    expect(leftover.rowCount).toBe(0);
  }, 20000);

  it('shows newly earned badges one after another and does not replay them', async () => {
    const { CheckInForm } = await import('./CheckInForm');
    const token = 'signed-test-token';
    const context = {
      venueId: '11111111-1111-1111-1111-111111111111',
      venueLabel: 'Test mosque',
      presenceToken: token,
      available: true,
      prayers: [{ prayer: 'fajr', label: 'Fajr', time: '06:30' }],
      credits: 1,
      message: null,
    };
    const recorded = {
      verified: true,
      status: 'checked_in',
      progress: { year: 2, days: 1, fajr: 1, zuhr: 1, asr: 0, maghrib: 0, isha: 0, week: 2, month: 2, badgeCount: 2 },
      newBadges: ['first_step', 'on_the_path'],
      celebrationsEnabled: true,
      prayers: ['fajr'],
      labels: ['Fajr'],
      creditsAdded: 1,
    };
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes('/api/check-in/context')) return Response.json(context);
      return Response.json(recorded);
    });
    vi.stubGlobal('fetch', fetchMock);
    const mount = document.createElement('div');
    document.body.append(mount);
    root = createRoot(mount);
    await act(async () => {
      root?.render(createElement(CheckInForm, { venueSlug: 'test-mosque', presenceToken: token }));
    });
    await waitFor(() => mount.querySelector<HTMLInputElement>('#aims')?.id);
    await act(async () => setInput(mount.querySelector<HTMLInputElement>('#aims')!, '123456'));
    await act(async () => {
      [...mount.querySelectorAll('button')].find((button) => button.textContent === 'Confirm attendance')?.click();
    });
    expect(mount.textContent).toContain('Check-in recorded');
    await act(async () => {
      [...mount.querySelectorAll('button')].find((button) => button.textContent === 'Continue')?.click();
    });
    await waitFor(() => (mount.textContent?.includes('First Step') ? 'first' : null));
    expect(mount.textContent).toContain('Next badge (1/2)');
    await act(async () => {
      [...mount.querySelectorAll('button')].find((button) => button.textContent?.startsWith('Next badge'))?.click();
    });
    await waitFor(() => (mount.textContent?.includes('On the Path') ? 'second' : null));
    expect(mount.querySelector('img')?.getAttribute('src')).toBe('/badges/on_the_path.png');
    expect(readFileSync('src/components/BadgeUnlockModal.module.css', 'utf8')).toContain('animation:');
    expect(readFileSync('src/components/CheckInSuccess.module.css', 'utf8')).toContain('animation:');
  }, 20000);

  it('thanks a guest who is not on the North West register without a badge', async () => {
    const { CheckInForm } = await import('./CheckInForm');
    const context = {
      venueId: '11111111-1111-1111-1111-111111111111',
      venueLabel: 'Test mosque',
      presenceToken: 'signed-test-token',
      available: true,
      prayers: [{ prayer: 'zuhr', label: 'Jummah', time: '13:30' }],
      credits: 2,
      message: null,
    };
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (String(url).includes('/api/check-in/context')) return Response.json(context);
      return Response.json({ status: 'outside_region', prayers: ['zuhr', 'asr'], labels: ['Jummah', 'Asr'] });
    }));
    const mount = document.createElement('div');
    document.body.append(mount);
    root = createRoot(mount);
    await act(async () => {
      root?.render(createElement(CheckInForm, { venueSlug: 'test-mosque', presenceToken: context.presenceToken }));
    });
    await waitFor(() => mount.querySelector<HTMLInputElement>('#aims')?.id);
    const input = mount.querySelector<HTMLInputElement>('#aims')!;
    await act(async () => setInput(input, '999999'));
    await act(async () => {
      mount.querySelector('form')?.requestSubmit();
    });
    await waitFor(() => (mount.textContent?.includes('Well done') ? 'thanks' : null));
    expect(mount.textContent).toContain('Jummah and Asr');
    expect(mount.textContent).toContain('not on the North West register');
    expect(mount.textContent).not.toContain('Achievement unlocked');
  });
});
