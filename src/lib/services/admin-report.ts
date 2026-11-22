import 'server-only';
import { addCalendarDays, periodRange, type PeriodKind } from '../periods';
import { QIADATS, type QiadatSlug } from '../qiadats';
import { reportSource } from '../store/gateway';
import type { Prayer } from '../timetable';

export type PrayerFilter = 'all' | Prayer;

const MIN_ELIGIBLE = 10;
const MIN_PARTICIPANTS = 5;
const MIN_NON_PARTICIPANTS = 5;

export type ReportCounts = {
  eligible: number;
  participants: number;
  credits: number;
  rate: number | null;
  suppressed: boolean;
};

export function suppressReport(eligible: number, participants: number): boolean {
  const nonParticipants = eligible - participants;
  return (
    eligible < MIN_ELIGIBLE ||
    participants < MIN_PARTICIPANTS ||
    nonParticipants < MIN_NON_PARTICIPANTS ||
    (eligible > 0 && (participants === 0 || participants === eligible))
  );
}

function rate(eligible: number, participants: number): number | null {
  if (eligible === 0) return null;
  return Math.round((1000 * participants) / eligible) / 10;
}

export type AdminReport = {
  selfReported: true;
  period: PeriodKind;
  start: string;
  end: string;
  anchor: string;
  prayer: PrayerFilter;
  qiadat: QiadatSlug | 'all';
  summary: ReportCounts;
  prayers: { prayer: Prayer; credits: number | null; participants: number | null; suppressed: boolean }[];
  qiadats: {
    qiadat: QiadatSlug;
    label: string;
    eligible: number | null;
    participants: number | null;
    credits: number | null;
    rate: number | null;
    rank: number | null;
    suppressed: boolean;
  }[];
  trend: { date: string; credits: number | null; participants: number | null; suppressed: boolean }[];
};

export async function buildAdminReport(input: {
  period: PeriodKind;
  anchor: string;
  prayer: PrayerFilter;
  qiadat: QiadatSlug | 'all';
}): Promise<AdminReport> {
  const range = periodRange(input.period, input.anchor);
  const periodStart = `${range.start}T00:00:00.000Z`;
  const periodEnd = `${range.end}T00:00:00.000Z`;
  const source = await reportSource();
  const qiadats = input.qiadat === 'all' ? QIADATS : QIADATS.filter((item) => item.slug === input.qiadat);
  const prayers: Prayer[] = input.prayer === 'all' ? ['fajr', 'zuhr', 'asr', 'maghrib', 'isha'] : [input.prayer];

  const rows = qiadats.map((qiadat) => {
    const eligible = new Set<string>();
    for (const membership of source.memberships) {
      if (membership.qiadat !== qiadat.slug) continue;
      const to = membership.effectiveTo ?? '9999-12-31T00:00:00.000Z';
      if (membership.effectiveFrom < periodEnd && to > periodStart) eligible.add(membership.memberId);
    }
    const participants = new Set<string>();
    let credits = 0;
    const byPrayer = new Map<Prayer, { credits: number; participants: Set<string> }>();
    for (const prayer of prayers) byPrayer.set(prayer, { credits: 0, participants: new Set() });
    const byDay = new Map<string, { credits: number; participants: Set<string> }>();
    for (const row of source.attendance) {
      if (row.qiadat !== qiadat.slug || row.prayerDate < range.start || row.prayerDate >= range.end) continue;
      if (input.prayer !== 'all' && row.prayer !== input.prayer) continue;
      if (!eligible.has(row.memberId)) continue;
      participants.add(row.memberId);
      credits += 1;
      const prayerBucket = byPrayer.get(row.prayer as Prayer);
      if (prayerBucket) {
        prayerBucket.credits += 1;
        prayerBucket.participants.add(row.memberId);
      }
      const day = byDay.get(row.prayerDate) ?? { credits: 0, participants: new Set<string>() };
      day.credits += 1;
      day.participants.add(row.memberId);
      byDay.set(row.prayerDate, day);
    }
    return { qiadat, eligible: eligible.size, participants: participants.size, credits, byPrayer, byDay };
  });

  const published = rows.map((row) => {
    const suppressed = suppressReport(row.eligible, row.participants);
    return {
      qiadat: row.qiadat.slug,
      label: row.qiadat.label,
      eligible: suppressed ? null : row.eligible,
      participants: suppressed ? null : row.participants,
      credits: suppressed ? null : row.credits,
      rate: suppressed ? null : rate(row.eligible, row.participants),
      rank: null as number | null,
      suppressed,
      ratio: row.eligible === 0 ? -1 : row.participants / row.eligible,
    };
  });
  const ranked = published
    .filter((row) => !row.suppressed)
    .sort((a, b) => b.ratio - a.ratio || a.label.localeCompare(b.label));
  ranked.forEach((row, index) => {
    const previous = ranked[index - 1];
    row.rank = previous && previous.ratio === row.ratio ? previous.rank : index + 1;
  });

  const visible = published.filter((row) => !row.suppressed);
  const visibleRows = rows.filter((row) => visible.some((item) => item.qiadat === row.qiadat.slug));
  const summaryEligible = visible.reduce((sum, row) => sum + (row.eligible ?? 0), 0);
  const summaryParticipants = visible.reduce((sum, row) => sum + (row.participants ?? 0), 0);
  const summaryCredits = visible.reduce((sum, row) => sum + (row.credits ?? 0), 0);
  const summarySuppressed = visible.length === 0;

  const prayerLines = prayers.map((prayer) => {
    let credits = 0;
    const participants = new Set<string>();
    for (const row of visibleRows) {
      const bucket = row.byPrayer.get(prayer);
      if (!bucket) continue;
      credits += bucket.credits;
      for (const member of bucket.participants) participants.add(`${row.qiadat.slug}:${member}`);
    }
    const participantCount = participants.size;
    const suppressed = summarySuppressed || suppressReport(summaryEligible, participantCount);
    return {
      prayer,
      credits: suppressed ? null : credits,
      participants: suppressed ? null : participantCount,
      suppressed,
    };
  });

  const trend = [];
  for (let date = range.start; date < range.end; date = addCalendarDays(date, 1)) {
    let credits = 0;
    let participants = 0;
    for (const row of visibleRows) {
      const day = row.byDay.get(date);
      if (!day) continue;
      credits += day.credits;
      participants += day.participants.size;
    }
    const suppressed = summarySuppressed || participants < MIN_PARTICIPANTS;
    trend.push({
      date,
      credits: suppressed ? null : credits,
      participants: suppressed ? null : participants,
      suppressed,
    });
  }

  return {
    selfReported: true,
    period: input.period,
    start: range.start,
    end: range.end,
    anchor: input.anchor,
    prayer: input.prayer,
    qiadat: input.qiadat,
    summary: {
      eligible: summarySuppressed ? 0 : summaryEligible,
      participants: summarySuppressed ? 0 : summaryParticipants,
      credits: summarySuppressed ? 0 : summaryCredits,
      rate: summarySuppressed ? null : rate(summaryEligible, summaryParticipants),
      suppressed: summarySuppressed,
    },
    prayers: prayerLines,
    qiadats: published.map((row) => ({
      qiadat: row.qiadat,
      label: row.label,
      eligible: row.eligible,
      participants: row.participants,
      credits: row.credits,
      rate: row.rate,
      rank: row.rank,
      suppressed: row.suppressed,
    })),
    trend,
  };
}
