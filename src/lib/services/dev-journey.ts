import 'server-only';
import { digestAimsHex } from '../aims';
import { getAimsHmacKey, isSyntheticMode } from '../config';
import { addCalendarDays, londonDateString, londonLocalToUtc } from '../periods';
import { issuePresenceToken } from '../presence';
import { defaultTimetable, resolveCheckIn } from '../timetable';
import { getVenueBySlug, insertEventSession, insertVenue, setSessionStatus, sqlQuery } from '../store/sql';

/** Obvious test AIMS. It is not a real membership number. */
export const DEV_AIMS_ID = '900001';
const DEV_SLUG = 'dev-mosque';

export function devJourneyEnabled(): boolean {
  return process.env.NODE_ENV !== 'production' && !isSyntheticMode();
}

function londonDayBounds(date: string) {
  return {
    opens: londonLocalToUtc(date, '00:00'),
    closes: londonLocalToUtc(addCalendarDays(date, 1), '00:00'),
  };
}

async function devMemberId(): Promise<string> {
  const { secret, version } = getAimsHmacKey();
  const digest = digestAimsHex(DEV_AIMS_ID, secret, version);
  const existing = await sqlQuery(
    `SELECT id FROM saff_private.members WHERE aims_digest = decode($1, 'hex') AND key_version = $2`,
    [digest, version],
  );
  const found = existing.rows[0]?.id ? String(existing.rows[0].id) : '';
  const memberId = found || String((
    await sqlQuery(
      `INSERT INTO saff_private.members (aims_digest, key_version) VALUES (decode($1, 'hex'), $2) RETURNING id`,
      [digest, version],
    )
  ).rows[0].id);
  const membership = await sqlQuery(
    `SELECT 1 FROM saff_private.memberships
     WHERE member_id = $1 AND effective_from <= now() AND (effective_to IS NULL OR effective_to > now())`,
    [memberId],
  );
  if ((membership.rowCount ?? 0) === 0) {
    await sqlQuery(
      `INSERT INTO saff_private.memberships (member_id, qiadat, effective_from)
       VALUES ($1, 'blackburn', now() - interval '2 days')`,
      [memberId],
    );
  }
  return memberId;
}

/** Local practice mosque, open session, and the 900001 test member. */
export async function prepareDevJourney() {
  if (!devJourneyEnabled()) throw new Error('dev_only');
  const memberId = await devMemberId();
  let venue = await getVenueBySlug(DEV_SLUG);
  if (!venue) venue = await insertVenue(DEV_SLUG, 'Development mosque', defaultTimetable(DEV_SLUG));

  const now = new Date();
  const slots = defaultTimetable(venue.id).map((slot, index) => ({ ...slot, id: `dev-${index}` }));
  const detection = resolveCheckIn(slots, venue.id, now);
  if (!detection.available) throw new Error('timetable');
  const primary = detection.slots[0];
  const date = londonDateString(now);
  const bounds = londonDayBounds(date);

  const existing = await sqlQuery(
    `SELECT s.id
     FROM saff_private.sessions s
     JOIN saff_private.events e ON e.id = s.event_id
     JOIN saff_private.salat_occurrences o ON o.id = s.salat_occurrence_id
     WHERE e.venue_id = $1 AND s.kind = 'salat' AND s.status = 'open'
       AND o.prayer = $2 AND o.prayer_date = $3
     ORDER BY s.starts_at DESC
     LIMIT 1`,
    [venue.id, primary.prayer, date],
  );
  let sessionId = existing.rows[0] ? String(existing.rows[0].id) : '';
  if (!sessionId) {
    const created = await insertEventSession({
      venueId: venue.id,
      eventKind: 'prayer',
      title: 'Development prayer',
      sessionKind: 'salat',
      prayer: primary.prayer,
      prayerDate: date,
      startsAt: londonLocalToUtc(date, primary.time),
      endsAt: bounds.closes,
      opensAt: bounds.opens,
      closesAt: bounds.closes,
    });
    sessionId = created.sessionId;
    await setSessionStatus(sessionId, 'open');
  } else {
    await sqlQuery(
      `UPDATE saff_private.sessions
       SET opens_at = LEAST(opens_at, $2::timestamptz),
           closes_at = GREATEST(closes_at, $3::timestamptz)
       WHERE id = $1 AND status = 'open'`,
      [sessionId, bounds.opens.toISOString(), bounds.closes.toISOString()],
    );
  }

  const { token } = issuePresenceToken({ venueId: venue.id, sessionId, ttlSeconds: 8 * 60 * 60 });
  const recorded = await sqlQuery(
    `SELECT count(*)::int AS count FROM saff_private.attendance WHERE member_id = $1 AND status = 'present'`,
    [memberId],
  );
  return {
    token,
    venueSlug: venue.slug,
    aimsId: DEV_AIMS_ID,
    prayers: detection.slots.map((slot) => slot.displayLabel),
    alreadyRecorded: Number(recorded.rows[0]?.count ?? 0) > 0,
  };
}

/** Clears only the development test member, so the first-check-in animation can play again. */
export async function resetDevMember() {
  if (!devJourneyEnabled()) throw new Error('dev_only');
  const { secret, version } = getAimsHmacKey();
  const digest = digestAimsHex(DEV_AIMS_ID, secret, version);
  const member = await sqlQuery(
    `SELECT id FROM saff_private.members WHERE aims_digest = decode($1, 'hex') AND key_version = $2`,
    [digest, version],
  );
  const memberId = member.rows[0]?.id ? String(member.rows[0].id) : '';
  if (!memberId) return;
  await sqlQuery(`DELETE FROM saff_private.member_badges WHERE member_id = $1`, [memberId]);
  await sqlQuery(`DELETE FROM saff_private.attendance WHERE member_id = $1`, [memberId]);
}
