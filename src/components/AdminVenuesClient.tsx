'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { QIADATS } from '@/lib/qiadats';

type Venue = {
  id: string;
  slug: string;
  label: string;
  active: boolean;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  postcode: string;
  countryCode: string;
  venueType: 'mosque' | 'salat_centre' | 'community_centre';
  qiadatScope: string | null;
  latitude: number | null;
  longitude: number | null;
  verificationStatus: 'pending_verification' | 'verified' | 'rejected';
  updatedAt: string | null;
};

const empty = {
  slug: '',
  label: '',
  addressLine1: '',
  addressLine2: '',
  city: '',
  postcode: '',
  countryCode: 'GB',
  venueType: 'mosque',
  qiadatScope: '',
  latitude: '',
  longitude: '',
  verificationStatus: 'pending_verification',
  active: false,
};

function byLabel(left: Venue, right: Venue) {
  return left.label.localeCompare(right.label, 'en-GB');
}

function withVenue(list: Venue[], venue: Venue) {
  return [...list.filter((row) => row.id !== venue.id), venue].sort(byLabel);
}

function savedMessage(venue: Venue) {
  if (venue.verificationStatus === 'verified' && venue.active) {
    return `${venue.label} is verified and open for check-in.`;
  }
  if (venue.verificationStatus === 'verified') {
    return `${venue.label} is verified. Tick Active for check-in before it appears on the public list.`;
  }
  return `${venue.label} is saved. It stays hidden until it is verified and active.`;
}

export function AdminVenuesClient({ venues, canEdit }: { venues: Venue[]; canEdit: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState(venues);
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setRows((current) => {
      const byId = new Map(current.map((venue) => [venue.id, venue]));
      for (const venue of venues) {
        const existing = byId.get(venue.id);
        if (!existing || (venue.updatedAt ?? '') >= (existing.updatedAt ?? '')) byId.set(venue.id, venue);
      }
      return [...byId.values()].sort(byLabel);
    });
  }, [venues]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return rows;
    return rows.filter((venue) =>
      `${venue.label} ${venue.city} ${venue.postcode} ${venue.slug}`.toLowerCase().includes(needle),
    );
  }, [query, rows]);

  function showSaved(venue: Venue | undefined, fallback: string) {
    if (!venue) {
      setMessage(fallback);
      router.refresh();
      return;
    }
    setRows((current) => withVenue(current, venue));
    setMessage(savedMessage(venue));
    setEditing(null);
    router.refresh();
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const latitude = String(data.get('latitude') ?? '');
    const longitude = String(data.get('longitude') ?? '');
    const body = {
      slug: String(data.get('slug')),
      label: String(data.get('label')),
      addressLine1: String(data.get('addressLine1')),
      addressLine2: String(data.get('addressLine2') ?? '') || null,
      city: String(data.get('city')),
      postcode: String(data.get('postcode')),
      countryCode: String(data.get('countryCode') || 'GB'),
      venueType: String(data.get('venueType')),
      qiadatScope: String(data.get('qiadatScope') ?? '') || null,
      latitude: latitude ? Number(latitude) : null,
      longitude: longitude ? Number(longitude) : null,
      coordinatesConfirmed: data.get('coordinatesConfirmed') === 'on',
      verificationStatus: String(data.get('verificationStatus')),
      active: data.get('active') === 'on',
    };
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch(editing ? `/api/admin/venues/${editing}` : '/api/admin/venues', {
        method: editing ? 'PATCH' : 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        setMessage('Unable to save that venue.');
        return;
      }
      const payload = (await response.json()) as { venue?: Venue };
      form.reset();
      showSaved(payload.venue, 'Venue saved.');
    } catch {
      setMessage('Unable to save that venue.');
    } finally {
      setBusy(false);
    }
  }

  async function archive(venue: Venue) {
    if (!window.confirm(`Archive ${venue.label}? Past attendance stays. New check-ins will not offer it.`)) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/admin/venues/${venue.id}/archive`, { method: 'POST', credentials: 'same-origin' });
      if (!response.ok) {
        setMessage('Unable to archive that venue.');
        return;
      }
      const payload = (await response.json()) as { venue?: Venue };
      if (payload.venue) {
        setRows((current) => withVenue(current, payload.venue as Venue));
        setMessage(`${payload.venue.label} is archived.`);
        if (editing === payload.venue.id) setEditing(null);
        router.refresh();
      } else {
        setMessage('Venue archived.');
        router.refresh();
      }
    } catch {
      setMessage('Unable to archive that venue.');
    } finally {
      setBusy(false);
    }
  }

  const current = rows.find((venue) => venue.id === editing);

  return (
    <div style={{ display: 'grid', gap: '1.25rem' }}>
      <section className="saff-card">
        <h2 style={{ marginTop: 0 }}>Mosques and Salat centres</h2>
        <p className="saff-muted">
          The printed QR is the same for every mosque. A suggested Qiadat is only an administrative note. It never changes a member&apos;s Qiadat.
        </p>
        <input className="saff-input" value={query} placeholder="Search name, city or postcode" onChange={(event) => setQuery(event.target.value)} />
        <div style={{ overflowX: 'auto' }}>
          <table className="saff-table">
            <thead>
              <tr>
                <th>Mosque</th>
                <th>Address</th>
                <th>Status</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((venue) => (
                <tr key={venue.id}>
                  <td>
                    {venue.label}
                    <div className="saff-muted">{venue.slug}</div>
                  </td>
                  <td>
                    {venue.addressLine1}, {venue.city} {venue.postcode}
                    <div className="saff-muted">{venue.qiadatScope ? `Admin note: ${venue.qiadatScope}` : 'Qiadat not assigned'}</div>
                  </td>
                  <td>
                    {venue.verificationStatus.replaceAll('_', ' ')}
                    {venue.active ? ' · active' : ' · hidden'}
                    {venue.updatedAt ? <div className="saff-muted">Updated {venue.updatedAt.slice(0, 16).replace('T', ' ')}</div> : null}
                  </td>
                  <td>
                    {canEdit ? (
                      <span style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <button type="button" className="saff-btn saff-btn-secondary" onClick={() => setEditing(venue.id)}>Edit</button>
                        {venue.active ? <button type="button" className="saff-btn saff-btn-secondary" disabled={busy} onClick={() => archive(venue)}>Archive</button> : null}
                        <a href={`/admin/timetable?venueId=${venue.id}`}>Times</a>
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {canEdit ? (
        <section className="saff-card">
          <h2 style={{ marginTop: 0 }}>{current ? `Edit ${current.label}` : 'Add mosque or Salat centre'}</h2>
          <form key={current?.id ?? 'new'} onSubmit={onSubmit} style={{ display: 'grid', gap: '0.75rem', maxWidth: 560 }}>
            <label>Name<input className="saff-input" name="label" required defaultValue={current?.label ?? empty.label} /></label>
            <label>Slug<input className="saff-input" name="slug" pattern="[a-z0-9-]+" required defaultValue={current?.slug ?? empty.slug} readOnly={current?.verificationStatus === 'verified'} /></label>
            <label>Type
              <select className="saff-input" name="venueType" defaultValue={current?.venueType ?? empty.venueType}>
                <option value="mosque">Mosque</option>
                <option value="salat_centre">Salat centre</option>
                <option value="community_centre">Community centre</option>
              </select>
            </label>
            <label>Address line 1<input className="saff-input" name="addressLine1" required defaultValue={current?.addressLine1 ?? ''} /></label>
            <label>Address line 2<input className="saff-input" name="addressLine2" defaultValue={current?.addressLine2 ?? ''} /></label>
            <label>Town or city<input className="saff-input" name="city" required defaultValue={current?.city ?? ''} /></label>
            <label>Postcode<input className="saff-input" name="postcode" required defaultValue={current?.postcode ?? ''} /></label>
            <label>Country<input className="saff-input" name="countryCode" maxLength={2} defaultValue={current?.countryCode ?? 'GB'} /></label>
            <label>Suggested Qiadat (not used for attendance)
              <select className="saff-input" name="qiadatScope" defaultValue={current?.qiadatScope ?? ''}>
                <option value="">Unassigned</option>
                {QIADATS.map((qiadat) => <option key={qiadat.slug} value={qiadat.slug}>{qiadat.label}</option>)}
              </select>
            </label>
            <label>Latitude<input className="saff-input" name="latitude" inputMode="decimal" defaultValue={current?.latitude ?? ''} /></label>
            <label>Longitude<input className="saff-input" name="longitude" inputMode="decimal" defaultValue={current?.longitude ?? ''} /></label>
            <label style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
              <input type="checkbox" name="coordinatesConfirmed" />
              I have checked this pin
            </label>
            <label>Verification
              <select className="saff-input" name="verificationStatus" defaultValue={current?.verificationStatus ?? 'pending_verification'}>
                <option value="pending_verification">Pending</option>
                <option value="verified">Verified</option>
                <option value="rejected">Rejected</option>
              </select>
            </label>
            <label style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
              <input type="checkbox" name="active" defaultChecked={current?.active ?? false} />
              Active for check-in
            </label>
            <button className="saff-btn" type="submit" disabled={busy}>{busy ? 'Saving…' : current ? 'Save changes' : 'Add venue'}</button>
          </form>
          <p className="saff-muted">Only a verified and active mosque appears on the public check-in list. The regional QR does not change.</p>
          <p role="status">{message}</p>
        </section>
      ) : null}
    </div>
  );
}
