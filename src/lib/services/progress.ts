import 'server-only';
import { qualifyingBadges } from '../badges';
import {
  dateInRange,
  dayRange,
  khuddamYearRange,
  londonDateString,
  monthRange,
  weekRange,
} from '../periods';
import { getStore, listAttendanceFacts } from '../store/memory';

export type ProgressSummary = {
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

export function computeProgress(memberId: string, now = new Date()): ProgressSummary {
  const store = getStore();
  const today = londonDateString(now);
  const year = khuddamYearRange(today);
  const week = weekRange(today);
  const month = monthRange(today);

  const present = store.attendance.filter((a) => a.memberId === memberId && a.status === 'present');
  const prayerRows = present
    .map((a) => {
      if (!a.salatOccurrenceId) return null;
      const occ = store.salatOccurrences.find((o) => o.id === a.salatOccurrenceId);
      return occ ? { ...a, occ } : null;
    })
    .filter(Boolean) as Array<{
    salatOccurrenceId: string;
    occ: { prayerDate: string; prayer: 'fajr' | 'zuhr' | 'asr' | 'maghrib' | 'isha' };
  }>;

  const uniqueByOcc = [
    ...new Map(prayerRows.map((r) => [r.salatOccurrenceId, r])).values(),
  ];

  const inYear = uniqueByOcc.filter((r) => dateInRange(r.occ.prayerDate, year.start, year.end));
  const inWeek = uniqueByOcc.filter((r) => dateInRange(r.occ.prayerDate, week.start, week.end));
  const inMonth = uniqueByOcc.filter((r) => dateInRange(r.occ.prayerDate, month.start, month.end));

  const badgeCount = store.badges.filter((b) => b.memberId === memberId && !b.revokedAt).length;

  return {
    year: inYear.length,
    days: new Set(inYear.map((row) => row.occ.prayerDate)).size,
    fajr: inYear.filter((r) => r.occ.prayer === 'fajr').length,
    zuhr: inYear.filter((r) => r.occ.prayer === 'zuhr').length,
    asr: inYear.filter((r) => r.occ.prayer === 'asr').length,
    maghrib: inYear.filter((r) => r.occ.prayer === 'maghrib').length,
    isha: inYear.filter((r) => r.occ.prayer === 'isha').length,
    week: inWeek.length,
    month: inMonth.length,
    badgeCount,
  };
}

export function evaluateNewBadges(memberId: string): string[] {
  const facts = listAttendanceFacts(memberId);
  const qualified = qualifyingBadges(facts);
  return qualified;
}

export function memberBadgeList(memberId: string) {
  const store = getStore();
  return store.badges
    .filter((b) => b.memberId === memberId)
    .map((b) => ({
      key: b.badgeCode,
      earnedAt: b.earnedAt,
      revoked: Boolean(b.revokedAt),
      iteration: b.iteration,
    }));
}

export function todayDayRange() {
  return dayRange(londonDateString());
}
