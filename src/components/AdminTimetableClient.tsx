'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

type Slot = {
  id: string;
  venueId: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  dayKind: 'daily' | 'friday';
  prayer: string;
  label: string | null;
  time: string;
  windowBeforeMin: number;
  windowAfterMin: number;
  combineGroup: string | null;
  override: boolean;
};

export function AdminTimetableClient({
  venues,
  slots,
}: {
  venues: { id: string; label: string }[];
  slots: Slot[];
}) {
  const router = useRouter();
  const [venueId, setVenueId] = useState(venues[0]?.id ?? '');
  const [message, setMessage] = useState('');
  const visible = useMemo(() => slots.filter((slot) => slot.venueId === venueId), [slots, venueId]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const effectiveTo = String(form.get('effectiveTo') ?? '');
    const body = {
      venueId,
      dayKind: String(form.get('dayKind')),
      prayer: String(form.get('prayer')),
      label: String(form.get('label') ?? '') || null,
      time: String(form.get('time')).slice(0, 5),
      windowBeforeMin: Number(form.get('windowBeforeMin')),
      windowAfterMin: Number(form.get('windowAfterMin')),
      combineGroup: String(form.get('combineGroup') ?? '') || null,
      effectiveFrom: String(form.get('effectiveFrom')),
      effectiveTo: effectiveTo || null,
      override: form.get('override') === 'on',
    };
    const response = await fetch('/api/admin/timetable', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    setMessage(response.ok ? 'Timetable saved.' : 'Unable to save that prayer time.');
    if (response.ok) {
      event.currentTarget.reset();
      router.refresh();
    }
  }

  async function remove(id: string) {
    const response = await fetch(`/api/admin/timetable?id=${id}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
    setMessage(response.ok ? 'Prayer time removed.' : 'Unable to remove that prayer time.');
    if (response.ok) router.refresh();
  }

  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      <section className="saff-card">
        <label>
          Mosque
          <select className="saff-input" value={venueId} onChange={(event) => setVenueId(event.target.value)}>
            {venues.map((venue) => (
              <option key={venue.id} value={venue.id}>
                {venue.label}
              </option>
            ))}
          </select>
        </label>
        <p className="saff-muted">
          Times are Europe/London and follow daylight saving. Give combined prayers the same time and the same
          combine group. Use a Friday row labelled Jummah for Zuhr. Set a future effective date to schedule a
          change, or mark a short date range as a temporary override.
        </p>
        <div style={{ overflowX: 'auto' }}>
          <table className="saff-table">
            <thead>
              <tr>
                <th>Day</th>
                <th>Prayer</th>
                <th>Time</th>
                <th>Window</th>
                <th>Combine</th>
                <th>From</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((slot) => (
                <tr key={slot.id}>
                  <td>{slot.dayKind === 'friday' ? 'Friday' : 'Daily'}</td>
                  <td>
                    {slot.label ?? slot.prayer}
                    {slot.override ? ' · override' : ''}
                  </td>
                  <td>{slot.time}</td>
                  <td>
                    −{slot.windowBeforeMin} / +{slot.windowAfterMin} min
                  </td>
                  <td>{slot.combineGroup ?? '—'}</td>
                  <td>
                    {slot.effectiveFrom}
                    {slot.effectiveTo ? ` → ${slot.effectiveTo}` : ''}
                  </td>
                  <td>
                    <button type="button" className="saff-btn saff-btn-secondary" onClick={() => remove(slot.id)}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="saff-card">
        <h2 style={{ marginTop: 0 }}>Add or schedule a prayer time</h2>
        <form onSubmit={onSubmit} style={{ display: 'grid', gap: '0.75rem', maxWidth: 480 }}>
          <label>
            Applies to
            <select className="saff-input" name="dayKind" defaultValue="daily">
              <option value="daily">Every day</option>
              <option value="friday">Friday</option>
            </select>
          </label>
          <label>
            Prayer
            <select className="saff-input" name="prayer" defaultValue="zuhr">
              <option value="fajr">Fajr</option>
              <option value="zuhr">Zuhr</option>
              <option value="asr">Asr</option>
              <option value="maghrib">Maghrib</option>
              <option value="isha">Isha</option>
            </select>
          </label>
          <label>
            Display label
            <input className="saff-input" name="label" placeholder="Jummah" />
          </label>
          <label>
            Congregational time
            <input className="saff-input" name="time" type="time" required defaultValue="13:30" />
          </label>
          <label>
            Window before (minutes)
            <input className="saff-input" name="windowBeforeMin" type="number" min={0} max={180} defaultValue={30} required />
          </label>
          <label>
            Window after (minutes)
            <input className="saff-input" name="windowAfterMin" type="number" min={0} max={180} defaultValue={30} required />
          </label>
          <label>
            Combine group
            <input className="saff-input" name="combineGroup" placeholder="midday" />
          </label>
          <label>
            Effective from
            <input className="saff-input" name="effectiveFrom" type="date" required defaultValue="2024-11-01" />
          </label>
          <label>
            Effective until (exclusive, optional)
            <input className="saff-input" name="effectiveTo" type="date" />
          </label>
          <label style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', minHeight: 44 }}>
            <input type="checkbox" name="override" />
            Temporary override
          </label>
          <button className="saff-btn" type="submit">
            Save prayer time
          </button>
        </form>
        <p role="status">{message}</p>
      </section>
    </div>
  );
}
