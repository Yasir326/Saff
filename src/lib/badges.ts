export type AttendanceFact = {
  sessionId: string;
  eventId: string;
  eventKind: 'prayer' | 'sej' | 'tarbiyyat';
  kind: 'salat' | 'activity' | 'qa';
  status: 'present' | 'void';
  occurrenceId?: string;
  prayerDate?: string;
  prayer?: 'fajr' | 'zuhr' | 'asr' | 'maghrib' | 'isha';
};

/** Facts must come from verified DB joins, not client input. */
export function qualifyingBadges(facts: AttendanceFact[]): string[] {
  const present = facts.filter((f) => f.status === 'present');
  const prayers = [
    ...new Map(
      present
        .filter((f) => f.kind === 'salat' && f.occurrenceId && f.prayerDate && f.prayer)
        .map((f) => [f.occurrenceId, f]),
    ).values(),
  ];
  const dates = [...new Set(prayers.map((f) => f.prayerDate!))].sort();
  const ordinal = (s: string) => Date.parse(`${s}T00:00:00Z`) / 86400000;
  const days = dates.map(ordinal);
  let run = 0;
  let longest = 0;
  for (let i = 0; i < days.length; i++) {
    run = i && days[i] - days[i - 1] === 1 ? run + 1 : 1;
    longest = Math.max(longest, run);
  }
  const activity = new Set(
    present.filter((f) => f.kind === 'activity' && f.eventKind === 'sej').map((f) => f.eventId),
  );
  const rules: Record<string, boolean> = {
    first_step: prayers.length >= 1,
    week_one: days.some((d, i) => i >= 2 && d - days[i - 2] <= 6),
    seven_day_steady: longest >= 7,
    early_riser: prayers.filter((f) => f.prayer === 'fajr').length >= 5,
    night_light: prayers.filter((f) => f.prayer === 'isha').length >= 5,
    on_the_path: prayers.length >= 10,
    active_together: prayers.some((f) => f.eventKind === 'sej' && activity.has(f.eventId)),
    open_mind: new Set(present.filter((f) => f.kind === 'qa').map((f) => f.sessionId)).size >= 2,
    month_by_month: new Set(dates.map((d) => d.slice(0, 7))).size >= 3,
  };
  return Object.keys(rules).filter((k) => rules[k]);
}
