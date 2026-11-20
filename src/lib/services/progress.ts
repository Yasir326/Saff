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
import { listBadges, listFacts } from '../store/gateway';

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

export async function computeProgress(memberId: string, now = new Date()): Promise<ProgressSummary> {
  const today = londonDateString(now);
  const year = khuddamYearRange(today);
  const week = weekRange(today);
  const month = monthRange(today);
  const facts = await listFacts(memberId);
  const prayerRows = facts.filter(
    (fact) => fact.status === 'present' && fact.occurrenceId && fact.prayerDate && fact.prayer,
  );
  const uniqueByOcc = [...new Map(prayerRows.map((row) => [row.occurrenceId, row])).values()];

  const inYear = uniqueByOcc.filter((row) => dateInRange(row.prayerDate!, year.start, year.end));
  const inWeek = uniqueByOcc.filter((row) => dateInRange(row.prayerDate!, week.start, week.end));
  const inMonth = uniqueByOcc.filter((row) => dateInRange(row.prayerDate!, month.start, month.end));
  const badgeCount = (await listBadges(memberId)).filter((badge) => !badge.revokedAt).length;

  return {
    year: inYear.length,
    days: new Set(inYear.map((row) => row.prayerDate)).size,
    fajr: inYear.filter((row) => row.prayer === 'fajr').length,
    zuhr: inYear.filter((row) => row.prayer === 'zuhr').length,
    asr: inYear.filter((row) => row.prayer === 'asr').length,
    maghrib: inYear.filter((row) => row.prayer === 'maghrib').length,
    isha: inYear.filter((row) => row.prayer === 'isha').length,
    week: inWeek.length,
    month: inMonth.length,
    badgeCount,
  };
}

export async function evaluateNewBadges(memberId: string): Promise<string[]> {
  return qualifyingBadges(await listFacts(memberId));
}

export async function memberBadgeList(memberId: string) {
  return (await listBadges(memberId)).map((badge) => ({
      key: badge.badgeCode,
      earnedAt: badge.earnedAt,
      revoked: Boolean(badge.revokedAt),
      iteration: badge.iteration,
    }));
}

export function todayDayRange() {
  return dayRange(londonDateString());
}
