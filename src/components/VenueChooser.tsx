'use client';

import { useEffect, useState } from 'react';
import { CheckInForm } from './CheckInForm';
import { nearestVenue, type PublicVenue } from '@/lib/venues';
import styles from './CheckInForm.module.css';

const STORAGE_KEY = 'saff-venue-slug';

export function VenueChooser() {
  const [venues, setVenues] = useState<PublicVenue[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [slug, setSlug] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [suggestion, setSuggestion] = useState<PublicVenue | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let ignore = false;
    void fetch('/api/check-in/venues', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error('venues'))))
      .then((data: { venues: PublicVenue[] }) => {
        if (ignore) return;
        setLoadFailed(false);
        setVenues(data.venues);
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved && data.venues.some((venue) => venue.slug === saved)) setSlug(saved);
      })
      .catch(() => {
        if (ignore) return;
        setLoadFailed(true);
        setVenues([]);
        setMessage('Unable to load the mosques. Check the connection and try again.');
      });
    return () => {
      ignore = true;
    };
  }, []);

  const selected = venues?.find((venue) => venue.slug === slug) ?? null;

  function confirm(next: string) {
    window.localStorage.setItem(STORAGE_KEY, next);
    setSlug(next);
    setConfirmed(true);
    setSuggestion(null);
  }

  function locate() {
    if (!navigator.geolocation || !venues) {
      setMessage('Choose a mosque from the list.');
      return;
    }
    setMessage('');
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const match = nearestVenue(venues, position.coords.latitude, position.coords.longitude);
        if (!match) {
          setMessage('No mosque has a location yet. Choose one from the list.');
          return;
        }
        setSuggestion(match);
      },
      () => setMessage('Location is off. Choose a mosque from the list.'),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 },
    );
  }

  if (confirmed && selected) {
    return (
      <div>
        <CheckInForm venueSlug={selected.slug} />
        <p className={styles.hint}>
          <button
            type="button"
            className="saff-btn saff-btn-secondary"
            onClick={() => setConfirmed(false)}
          >
            Change mosque
          </button>
        </p>
        <p className={`${styles.hint} saff-muted`}>
          This records self-reported attendance. It is not proof you were at the mosque, and it does not change your Qiadat.
        </p>
      </div>
    );
  }

  return (
    <section className={styles.wrap}>
      <h1 className={styles.title}>Choose a mosque</h1>
      <div className={styles.panel}>
        <p className={styles.prayer}>Same QR at every North West mosque</p>
        {venues === null ? <p>Loading mosques…</p> : null}
        {venues && venues.length === 0 && !loadFailed ? (
          <p>No mosque is open for check-in yet. A regional administrator confirms each mosque first.</p>
        ) : null}
        {venues && venues.length > 0 ? (
          <>
            <label className={styles.label} htmlFor="mosque">
              Mosque
            </label>
            <select
              id="mosque"
              className={styles.input}
              value={slug}
              onChange={(event) => setSlug(event.target.value)}
            >
              <option value="">Select a mosque</option>
              {venues.map((venue) => (
                <option key={venue.slug} value={venue.slug}>
                  {venue.label} · {venue.city}
                </option>
              ))}
            </select>
            <button className={styles.button} type="button" disabled={!selected} onClick={() => selected && confirm(selected.slug)}>
              Continue
            </button>
            <button className="saff-btn saff-btn-secondary" type="button" onClick={locate}>
              Use my location
            </button>
          </>
        ) : null}
        {suggestion ? (
          <p>
            Nearest published mosque: <strong>{suggestion.label}</strong>, {suggestion.city}.{' '}
            <button type="button" className="saff-btn" onClick={() => confirm(suggestion.slug)}>
              Use this mosque
            </button>
          </p>
        ) : null}
        <p className={styles.hint}>Choosing a mosque only selects its prayer times. Your Qiadat stays the one on the membership list.</p>
        <p className={styles.status} role="status">{message}</p>
      </div>
    </section>
  );
}
