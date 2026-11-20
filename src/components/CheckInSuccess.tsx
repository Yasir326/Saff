'use client';

import styles from './CheckInSuccess.module.css';

export function CheckInSuccess({
  prayers,
  total,
  visitor = false,
  onDone,
}: {
  prayers: string[];
  total: number;
  visitor?: boolean;
  onDone: () => void;
}) {
  const recorded = prayers.join(' and ') || 'This Salat';
  return (
    <div className={styles.backdrop}>
      <section className={`${styles.card} check-in-success`} role="dialog" aria-modal="true" aria-labelledby="check-in-success-title">
        <div className={styles.mark} aria-hidden="true">
          <svg viewBox="0 0 36 36">
            <path d="M8 18.5 15 25.5 28 11" />
          </svg>
        </div>
        <h2 id="check-in-success-title" className={styles.title}>
          {visitor ? 'Well done' : 'Check-in recorded'}
        </h2>
        <p className={styles.prayers}>{recorded}</p>
        <p className={styles.count}>
          {visitor
            ? 'This AIMS ID is not on the North West register, so it is not added to the regional count.'
            : `${total} Salat this Khuddam year`}
        </p>
        <button type="button" className={styles.button} onClick={onDone}>
          Continue
        </button>
      </section>
    </div>
  );
}
