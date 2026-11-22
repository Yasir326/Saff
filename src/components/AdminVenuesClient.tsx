'use client';

import { useMemo, useState, type FormEvent } from 'react';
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

export function AdminVenuesClient({ venues, canEdit }: { venues: Venue[]; canEdit: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return venues;
    return venues.filter((venue) =>
      `${venue.label} ${venue.city} ${venue.postcode} ${venue.slug}`.toLowerCase().includes(needle),
    );
  }, [query, venues]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const latitude = String(form.get('latitude') ?? '');
    const longitude = String(form.get('longitude') ?? '');
    const body = {
      slug: String(form.get('slug')),
      label: String(form.get('label')),
      addressLine1: String(form.get('addressLine1')),
      addressLine2: String(form.get('addressLine2') ?? '') || null,
      city: String(form.get('city')),
      postcode: String(form.get('postcode')),
      countryCode: String(form.get('countryCode') || 'GB'),
      venueType: String(form.get('venueType')),
      qiadatScope: String(form.get('qiadatScope') ?? '') || null,
      latitude: latitude ? Number(latitude) : null,
      longitude: longitude ? Number(longitude) : null,
      coordinatesConfirmed: form.get('coordinatesConfirmed') === 'on',
      verificationStatus: String(form.get('verificationStatus')),
      active: form.get('active') === 'on',
    };
    const response = await fetch(editing ? `/api/admin/venues/${editing}` : '/api/admin/venues', {
      method: editing ? 'PATCH' : 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    setMessage(response.ok ? 'Venue saved. It stays hidden until it is verified and active.' : 'Unable to save that venue.');
    if (response.ok) {
      setEditing(null);
      event.currentTarget.reset();
      router.refresh();
    }
  }

  async function archive(venue: Venue) {
    if (!window.confirm(`Archive ${venue.label}? Past attendance stays. New check-ins will not offer it.`)) return;
    const response = await fetch(`/api/admin/venues/${venue.id}/archive`, { method: 'POST', credentials: 'same-origin' });
    setMessage(response.ok ? 'Venue archived.' : 'Unable to archive that venue.');
    if (response.ok) router.refresh();
  }

  const current = venues.find((venue) => venue.id === editing);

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
                        {venue.active ? <button type="button" className="saff-btn saff-btn-secondary" onClick={() => archive(venue)}>Archive</button> : null}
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
            <button className="saff-btn" type="submit">{current ? 'Save changes' : 'Add venue'}</button>
          </form>
          <p className="saff-muted">Only a verified and active mosque appears on the public check-in list. The regional QR does not change.</p>
          <p role="status">{message}</p>
        </section>
      ) : null}
    </div>
  );
}
