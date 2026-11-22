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
  today,
  initialVenueId = '',
  canEdit,
}: {
  venues: { id: string; label: string }[];
  slots: Slot[];
  today: string;
  initialVenueId?: string;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [venueId, setVenueId] = useState(venues.some((venue) => venue.id === initialVenueId) ? initialVenueId : venues[0]?.id ?? '');
  const [message, setMessage] = useState('');
  const [draft, setDraft] = useState<Partial<Slot> | null>(null);
  const [previewAt, setPreviewAt] = useState(`${today}T13:30`);
  const [preview, setPreview] = useState('');
  const visible = useMemo(() => slots.filter((slot) => slot.venueId === venueId), [slots, venueId]);
  const current = visible.filter((slot) => slot.effectiveFrom <= today && (!slot.effectiveTo || today < slot.effectiveTo));
  const upcoming = visible.filter((slot) => slot.effectiveFrom > today);
  const past = visible.filter((slot) => Boolean(slot.effectiveTo && slot.effectiveTo <= today));

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const effectiveTo = String(form.get('effectiveTo') ?? '');
    const body = {
      ...(draft?.id ? { id: draft.id } : {}),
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
      setDraft(null);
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

  async function deactivate(slot: Slot) {
    if (slot.effectiveFrom > today) {
      await remove(slot.id);
      return;
    }
    if (!window.confirm('Stop using this prayer time from today? Check-ins already recorded stay as they are.')) return;
    const response = await fetch('/api/admin/timetable', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...slot, effectiveTo: today }),
    });
    setMessage(response.ok ? 'Prayer time closed from today.' : 'Unable to close that prayer time.');
    if (response.ok) router.refresh();
  }

  async function showPreview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const response = await fetch(`/api/admin/timetable?venueId=${venueId}&at=${previewAt}`, { cache: 'no-store' });
    if (!response.ok) {
      setPreview('Unable to preview that time.');
      return;
    }
    const data = (await response.json()) as {
      scheduled: { available: boolean; labels: string[]; next: { label: string; date: string; time: string } | null } | null;
    };
    const scheduled = data.scheduled;
    setPreview(
      scheduled?.available
        ? `Would credit ${scheduled.labels.join(' and ')}.`
        : `Nothing would be credited. Next: ${scheduled?.next ? `${scheduled.next.label} on ${scheduled.next.date} at ${scheduled.next.time}` : 'none scheduled'}.`,
    );
  }

  function rows(title: string, items: Slot[]) {
    return (
      <>
        <h3>{title}</h3>
        {items.length === 0 ? <p className="saff-muted">None.</p> : null}
        {items.map((slot) => (
          <p key={slot.id}>
            {slot.dayKind === 'friday' ? 'Friday' : 'Daily'} {slot.label ?? slot.prayer} {slot.time} · −{slot.windowBeforeMin}/+{slot.windowAfterMin} min
            {slot.combineGroup ? ` · ${slot.combineGroup}` : ''} · {slot.effectiveFrom}
            {slot.effectiveTo ? ` → ${slot.effectiveTo}` : ''}
            {canEdit ? (
              <>
                {' '}
                <button type="button" className="saff-btn saff-btn-secondary" onClick={() => setDraft(slot)}>Edit</button>{' '}
                <button type="button" className="saff-btn saff-btn-secondary" onClick={() => setDraft({ ...slot, id: undefined, effectiveFrom: today, effectiveTo: null })}>Duplicate</button>{' '}
                <button type="button" className="saff-btn saff-btn-secondary" onClick={() => deactivate(slot)}>Deactivate</button>
              </>
            ) : null}
          </p>
        ))}
      </>
    );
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
        {current.length === 0 ? <p>This mosque has no current prayer times, so members cannot check in here.</p> : null}
        {rows('Current', current)}
        {rows('Upcoming', upcoming)}
        {rows('Earlier versions', past)}
        <form onSubmit={showPreview} style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'end' }}>
          <label>What would be credited at
            <input className="saff-input" type="datetime-local" value={previewAt} onChange={(event) => setPreviewAt(event.target.value)} />
          </label>
          <button className="saff-btn saff-btn-secondary" type="submit">Preview</button>
        </form>
        <p role="status">{preview}</p>
      </section>

      {canEdit ? <section className="saff-card">
        <h2 style={{ marginTop: 0 }}>{draft?.id ? 'Edit prayer time' : 'Add or schedule a prayer time'}</h2>
        <form key={draft?.id ?? draft?.effectiveFrom ?? 'new'} onSubmit={onSubmit} style={{ display: 'grid', gap: '0.75rem', maxWidth: 480 }}>
          <label>
            Applies to
            <select className="saff-input" name="dayKind" defaultValue={draft?.dayKind ?? 'daily'}>
              <option value="daily">Every day</option>
              <option value="friday">Friday</option>
            </select>
          </label>
          <label>
            Prayer
            <select className="saff-input" name="prayer" defaultValue={draft?.prayer ?? 'zuhr'}>
              <option value="fajr">Fajr</option>
              <option value="zuhr">Zuhr</option>
              <option value="asr">Asr</option>
              <option value="maghrib">Maghrib</option>
              <option value="isha">Isha</option>
            </select>
          </label>
          <label>
            Display label
            <input className="saff-input" name="label" placeholder="Jummah" defaultValue={draft?.label ?? ''} />
          </label>
          <label>
            Congregational time
            <input className="saff-input" name="time" type="time" required defaultValue={draft?.time ?? '13:30'} />
          </label>
          <label>
            Window before (minutes)
            <input className="saff-input" name="windowBeforeMin" type="number" min={0} max={180} defaultValue={draft?.windowBeforeMin ?? 30} required />
          </label>
          <label>
            Window after (minutes)
            <input className="saff-input" name="windowAfterMin" type="number" min={0} max={180} defaultValue={draft?.windowAfterMin ?? 30} required />
          </label>
          <label>
            Combine group
            <input className="saff-input" name="combineGroup" placeholder="midday" defaultValue={draft?.combineGroup ?? ''} />
          </label>
          <label>
            Effective from
            <input className="saff-input" name="effectiveFrom" type="date" required defaultValue={draft?.effectiveFrom ?? '2024-11-01'} />
          </label>
          <label>
            Effective until (exclusive, optional)
            <input className="saff-input" name="effectiveTo" type="date" defaultValue={draft?.effectiveTo ?? ''} />
          </label>
          <label style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', minHeight: 44 }}>
            <input type="checkbox" name="override" defaultChecked={draft?.override ?? false} />
            Temporary override
          </label>
          <button className="saff-btn" type="submit">
            {draft?.id ? 'Save changes' : 'Save prayer time'}
          </button>
        </form>
        <p role="status">{message}</p>
      </section> : <p role="status">{message}</p>}
    </div>
  );
}
