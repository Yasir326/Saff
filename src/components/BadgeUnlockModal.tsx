'use client';

import { CSSProperties, useEffect, useRef, useState } from 'react';
import type { BadgeDefinition } from './badgeCatalog';
import styles from './BadgeUnlockModal.module.css';

type BadgeUnlockModalProps = {
  badge: BadgeDefinition;
  onClose: () => void;
  primaryLabel?: string;
};

const particles = Array.from({ length: 18 }, (_, i) => ({
  angle: `${(i * 360) / 18}deg`,
  distance: `${95 + (i % 4) * 17}px`,
  delay: `${(i % 5) * 24}ms`,
  hue: i % 3 === 0 ? '#e7b65a' : i % 3 === 1 ? '#3cd4c1' : '#f8e8b2',
}));

/** Show only for awards returned by the server. Never award from client-side counts. */
export function BadgeUnlockModal({ badge, onClose, primaryLabel = 'Continue' }: BadgeUnlockModalProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement as HTMLElement | null;
    buttonRef.current?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'Tab') {
        // This dialog currently contains one focusable element.
        event.preventDefault();
        buttonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('keydown', handleKey);
      previousFocus?.focus?.();
    };
  }, [onClose]);

  return (
    <div
      className={styles.backdrop}
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <section
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="badge-unlock-title"
        aria-describedby="badge-unlock-description"
      >
        <div className={styles.ambient} aria-hidden="true" />
        <div className={styles.eyebrow}><span className={styles.sparkle}>✦</span> Achievement unlocked <span className={styles.sparkle}>✦</span></div>
        <div className={styles.stage} aria-hidden="true">
          <div className={styles.rays} />
          <div className={styles.halo} />
          {particles.map((particle, index) => (
            <span
              key={index}
              className={styles.particle}
              style={{
                '--angle': particle.angle,
                '--distance': particle.distance,
                '--delay': particle.delay,
                '--particle-color': particle.hue,
              } as CSSProperties}
            />
          ))}
          <img src={badge.image} alt="" className={styles.medal} width={220} height={220} />
          <div className={styles.medalShadow} />
        </div>
        <p className={styles.tag}>New badge earned</p>
        <h2 className={styles.title} id="badge-unlock-title">{badge.name}</h2>
        <p className={styles.description} id="badge-unlock-description">{badge.description}</p>
        <button ref={buttonRef} type="button" onClick={onClose} className={styles.button}>
          {primaryLabel} <span aria-hidden="true">→</span>
        </button>
        <p className={styles.footer}>Your achievements are saved in My Badges</p>
      </section>
    </div>
  );
}

/** If several server-issued badges unlock together, display them one at a time. */
export function BadgeUnlockQueue({
  badges,
  onComplete,
}: {
  badges: BadgeDefinition[];
  onComplete: () => void;
}) {
  const [index, setIndex] = useState(0);
  if (index >= badges.length) return null;
  const current = badges[index];
  const isLast = index === badges.length - 1;
  return (
    <BadgeUnlockModal
      key={`${current.key}-${index}`}
      badge={current}
      primaryLabel={isLast ? 'Done' : `Next badge (${index + 1}/${badges.length})`}
      onClose={() => isLast ? onComplete() : setIndex((i) => i + 1)}
    />
  );
}
