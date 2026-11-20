'use client';

import { useState } from 'react';
import { CheckInForm } from './CheckInForm';
import styles from './DevCheckIn.module.css';

export function DevCheckIn({
  token,
  venueSlug,
  aimsId,
  prayers,
  alreadyRecorded,
}: {
  token: string;
  venueSlug: string;
  aimsId: string;
  prayers: string[];
  alreadyRecorded: boolean;
}) {
  const [run, setRun] = useState(0);
  const [busy, setBusy] = useState(false);
  const [replayed, setReplayed] = useState(false);
  const recorded = alreadyRecorded && !replayed;

  async function replay() {
    setBusy(true);
    try {
      const response = await fetch('/api/dev/journey/reset', { method: 'POST' });
      if (!response.ok) return;
      setReplayed(true);
      setRun((value) => value + 1);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.page}>
      <aside className={styles.note}>
        <p className={styles.kicker}>Development check-in</p>
        <p>
          This uses the real check-in. Test AIMS <strong>{aimsId}</strong> records {prayers.join(' and ')}.
          {recorded
            ? ' It is already recorded today, so the badge will not play again.'
            : ' The first time unlocks First Step.'}
        </p>
        <p>Any other AIMS ID gets Well done and is not saved.</p>
        <button type="button" className={styles.replay} onClick={replay} disabled={busy}>
          {busy ? 'Resetting…' : 'Play the first check-in again'}
        </button>
      </aside>
      <CheckInForm key={run} venueSlug={venueSlug} presenceToken={token} initialAimsId={aimsId} />
    </div>
  );
}
