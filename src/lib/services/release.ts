import 'server-only';
import { randomUUID } from 'node:crypto';
import { periodRange, type PeriodKind, londonDateString, londonLocalToUtc } from '../periods';
import type { Prayer } from '../timetable';

type PrayerFilter = 'all' | Prayer;
import { QIADATS } from '../qiadats';
import { getStore, releaseRowsFor } from '../store/memory';
import type { Release, ReleaseRow } from '../store/types';

const MIN_ELIGIBLE = 10;
const MIN_PARTICIPANTS = 5;
const MIN_NON_PARTICIPANTS = 5;

export function getLeaderboard(period: PeriodKind, anchor: string, prayer: PrayerFilter) {
  const store = getStore();
  const range = periodRange(period, anchor);
  const release: Release | undefined = [...store.releases]
    .filter(
      (item) =>
        item.period === period &&
        item.prayerFilter === prayer &&
        item.startDate === range.start &&
        item.endDate === range.end,
    )
    .sort((a, b) => b.revision - a.revision || b.approvedAt.localeCompare(a.approvedAt))[0];

  if (!release) {
    return {
      published: false,
      period,
      start: range.start,
      end: range.end,
      prayer,
      releaseVersion: null,
      asOf: null,
      definitionVersion: 1,
      stale: false,
      rows: QIADATS.map((q) => ({
        qiadat: q.slug,
        label: q.label,
        eligible: null,
        participants: null,
        credits: null,
        rate: null,
        rank: null,
        suppressed: true,
      })),
    };
  }

  const rows = releaseRowsFor(release.id);
  const bySlug = new Map(rows.map((r) => [r.qiadat, r]));
  const mapped = QIADATS.map((q) => {
    const r = bySlug.get(q.slug);
    if (!r || r.suppressed) {
      return {
        qiadat: q.slug,
        label: q.label,
        eligible: null,
        participants: null,
        credits: null,
        rate: null,
        rank: null,
        suppressed: true,
      };
    }
    return {
      qiadat: q.slug,
      label: q.label,
      eligible: r.eligible,
      participants: r.participants,
      credits: r.credits,
      rate: r.rate,
      rank: r.rank,
      suppressed: false,
    };
  });
  mapped.sort((a, b) => {
    if (a.suppressed !== b.suppressed) return a.suppressed ? 1 : -1;
    if (!a.suppressed && a.rank !== b.rank) return (a.rank ?? 0) - (b.rank ?? 0);
    return a.label.localeCompare(b.label);
  });
  return {
    published: true,
    period: release.period,
    start: release.startDate,
    end: release.endDate,
    prayer: release.prayerFilter,
    releaseVersion: `${release.id}:${release.revision}`,
    asOf: release.asOf,
    definitionVersion: release.definitionVersion,
    stale: Date.now() - Date.parse(release.asOf) > 48 * 3600_000,
    rows: mapped,
  };
}

export function buildAndApproveRelease(input: {
  period: PeriodKind;
  anchor?: string;
  prayerFilter?: PrayerFilter;
}) {
  const store = getStore();
  const anchor = input.anchor ?? londonDateString();
  const prayerFilter: PrayerFilter = input.prayerFilter ?? 'all';
  const { start, end } = periodRange(input.period, anchor);
  const periodStart = londonLocalToUtc(start, '00:00').toISOString();
  const periodEnd = londonLocalToUtc(end, '00:00').toISOString();
  const asOf = new Date().toISOString();

  type Agg = { eligible: Set<string>; participants: Set<string>; credits: number };
  const aggs = new Map<string, Agg>();
  for (const q of QIADATS) {
    aggs.set(q.slug, { eligible: new Set(), participants: new Set(), credits: 0 });
  }

  for (const mem of store.memberships) {
    const from = mem.effectiveFrom;
    const to = mem.effectiveTo ?? '9999-12-31T00:00:00.000Z';
    // Rough overlap with period window using date strings on membership instants.
    if (from < periodEnd && to > periodStart) {
      aggs.get(mem.qiadat)?.eligible.add(mem.memberId);
    }
  }

  for (const a of store.attendance) {
    if (a.status !== 'present' || !a.salatOccurrenceId) continue;
    const occ = store.salatOccurrences.find((o) => o.id === a.salatOccurrenceId);
    if (!occ) continue;
    if (occ.prayerDate < start || occ.prayerDate >= end) continue;
    if (prayerFilter !== 'all' && occ.prayer !== prayerFilter) continue;
    const bucket = aggs.get(a.qiadat);
    if (!bucket) continue;
    if (bucket.eligible.has(a.memberId)) {
      bucket.participants.add(a.memberId);
      bucket.credits += 1;
    }
  }

  const release: Release = {
    id: randomUUID(),
    period: input.period,
    startDate: start,
    endDate: end,
    prayerFilter,
    asOf,
    definitionVersion: 1,
    revision: 1,
    approvedAt: asOf,
  };
  store.releases.push(release);

  const computed = QIADATS.map((q) => {
    const agg = aggs.get(q.slug)!;
    const eligible = agg.eligible.size;
    const participants = agg.participants.size;
    const credits = agg.credits;
    const nonParticipants = eligible - participants;
    const suppress =
      eligible < MIN_ELIGIBLE ||
      participants < MIN_PARTICIPANTS ||
      nonParticipants < MIN_NON_PARTICIPANTS ||
      (eligible > 0 && (participants === 0 || participants === eligible));
    const rate = eligible === 0 ? null : Math.round((1000 * participants) / eligible) / 10;
    return {
      qiadat: q.slug,
      eligible,
      participants,
      credits,
      rate,
      suppressed: suppress,
      ratio: eligible === 0 ? -1 : participants / eligible,
    };
  });

  const ranked = computed
    .filter((c) => !c.suppressed)
    .sort((a, b) => b.ratio - a.ratio || a.qiadat.localeCompare(b.qiadat));

  let rank = 1;
  const rankMap = new Map<string, number>();
  for (let i = 0; i < ranked.length; i++) {
    if (i > 0 && ranked[i].ratio < ranked[i - 1].ratio) rank = i + 1;
    rankMap.set(ranked[i].qiadat, rank);
  }

  for (const c of computed) {
    const row: ReleaseRow = c.suppressed
      ? {
          releaseId: release.id,
          qiadat: c.qiadat,
          suppressed: true,
          eligible: null,
          participants: null,
          credits: null,
          rate: null,
          rank: null,
        }
      : {
          releaseId: release.id,
          qiadat: c.qiadat,
          suppressed: false,
          eligible: c.eligible,
          participants: c.participants,
          credits: c.credits,
          rate: c.rate,
          rank: rankMap.get(c.qiadat) ?? null,
        };
    store.releaseRows.push(row);
  }

  return release;
}

export function exportReleaseCsv(period: PeriodKind, anchor: string, prayer: PrayerFilter) {
  const data = getLeaderboard(period, anchor, prayer);
  const header = [
    'qiadat',
    'label',
    'eligible',
    'participants',
    'credits',
    'rate',
    'rank',
    'suppressed',
    'period',
    'start',
    'end',
    'prayer',
    'asOf',
    'releaseVersion',
  ];
  const escape = (v: unknown) => {
    const s = v == null ? '' : String(v);
    if (/^[=+\-@]/.test(s)) return `"'${s.replace(/"/g, '""')}"`;
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const lines = [header.join(',')];
  for (const row of data.rows) {
    if (row.suppressed) {
      lines.push(
        [
          row.qiadat,
          row.label,
          '',
          '',
          '',
          '',
          '',
          'true',
          data.period,
          data.start,
          data.end,
          data.prayer,
          data.asOf ?? '',
          data.releaseVersion ?? '',
        ]
          .map(escape)
          .join(','),
      );
    } else {
      lines.push(
        [
          row.qiadat,
          row.label,
          row.eligible,
          row.participants,
          row.credits,
          row.rate,
          row.rank,
          'false',
          data.period,
          data.start,
          data.end,
          data.prayer,
          data.asOf ?? '',
          data.releaseVersion ?? '',
        ]
          .map(escape)
          .join(','),
      );
    }
  }
  return lines.join('\n');
}
