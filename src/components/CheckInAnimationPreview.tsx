'use client';

import { useState } from 'react';
import { BadgeUnlockQueue } from './BadgeUnlockModal';
import { badgeCatalog } from './badgeCatalog';
import { CheckInSuccess } from './CheckInSuccess';

const sampleBadges = [badgeCatalog.first_step, badgeCatalog.on_the_path];

/** Local viewing of the recorded-check-in sequence. It does not call the API. */
export function CheckInAnimationPreview() {
  const [playing, setPlaying] = useState(true);
  const [badges, setBadges] = useState(false);

  return (
    <section className="saff-card" style={{ maxWidth: 480 }}>
      <h1 style={{ marginTop: 0, fontSize: '1.45rem' }}>Check-in animation</h1>
      <p className="saff-muted" style={{ marginTop: 0 }}>
        This preview uses the same success and badge animations as a newly recorded check-in. Nothing is saved.
      </p>
      <button
        type="button"
        className="saff-btn"
        onClick={() => {
          setBadges(false);
          setPlaying(true);
        }}
      >
        Play again
      </button>
      {playing && (
        <CheckInSuccess
          prayers={['Jummah', 'Asr']}
          total={2}
          onDone={() => {
            setPlaying(false);
            setBadges(true);
          }}
        />
      )}
      {badges && (
        <BadgeUnlockQueue
          key="preview"
          badges={sampleBadges}
          onComplete={() => setBadges(false)}
        />
      )}
    </section>
  );
}
