'use client';

import { useEffect, useState, type FormEvent } from 'react';
import {
  checkInWindowCopy,
  defaultTimetable,
  describeDayWindows,
  resolveCheckIn,
  unavailableCopy,
  type DayWindow,
  type PrayerSlot,
} from '@/lib/timetable';

function previewSlots(): PrayerSlot[] {
  return defaultTimetable('local').map((slot, index) => ({ ...slot, id: `local-${index}` }));
}

export function OpenCheckInForm() {
  const [aimsId, setAimsId] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [windows, setWindows] = useState<DayWindow[]>([]);

  useEffect(() => {
    const kick = window.setTimeout(() => {
      setWindows(describeDayWindows(previewSlots(), 'local'));
    }, 0);
    return () => window.clearTimeout(kick);
  }, []);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const aims = aimsId.trim();
    if (!/^[0-9]{1,32}$/.test(aims)) {
      setMessage('Enter a numeric AIMS ID.');
      return;
    }
    setBusy(true);
    const slots = previewSlots();
    const detection = resolveCheckIn(slots, 'local');
    setWindows(describeDayWindows(slots, 'local'));
    setMessage(
      detection.available
        ? checkInWindowCopy(detection.slots)
        : unavailableCopy(detection.next, detection.date),
    );
    setBusy(false);
  }

  return (
    <form onSubmit={onSubmit} style={{ display: 'grid', gap: '0.85rem' }}>
      <p className="saff-muted" style={{ marginTop: 0 }}>
        You can check in at any time. It is logged as the closest prayer.
      </p>
      <ul style={{ margin: 0, paddingLeft: '1.2rem' }}>
        {windows.map((row) => (
          <li key={row.label}>
            {row.label} at {row.time}
          </li>
        ))}
      </ul>
      <label htmlFor="aims" style={{ fontWeight: 600 }}>
        AIMS ID
      </label>
      <input
        id="aims"
        className="saff-input"
        name="aims"
        value={aimsId}
        onChange={(event) => setAimsId(event.target.value)}
        inputMode="numeric"
        autoComplete="off"
        type="text"
        pattern="[0-9]{1,32}"
        maxLength={32}
        placeholder="Enter your AIMS ID"
        required
      />
      <button className="saff-btn" type="submit" disabled={busy}>
        {busy ? 'Checking in…' : 'Check in'}
      </button>
      <p role="status" aria-live="polite" style={{ minHeight: '1.5rem' }}>
        {message}
      </p>
    </form>
  );
}
