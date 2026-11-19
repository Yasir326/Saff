> Historical animation-only notes. File paths refer to the original package. For Saff, follow `../requirements.md`, `../README.md` and the updated integration example; old response snippets are superseded.

# North West Tarbiyyat — Badge Unlock UI (Option A)

Reusable **presentational component** for a Next.js app, plus a browser-based animated preview using the original 9 PNG badge illustrations. The UI is implementation-ready; it is **not** a complete attendance system.

## Preview the animation

A short animated GIF illustration is included at `Badge_Unlock_Animation_Preview.gif`. The browser demo uses actual CSS animations.

1. Unzip the package.
2. Open `demo/index.html` in a browser. This is a self-contained static demo with local assets and no build step.
3. Click a badge, **Preview first badge**, or **Simulate a check-in**.
4. Scan simulation twice: first shows the badge; second shows `Already checked in`, with no new animation.

## Add to Next.js

1. Copy `public/badges/*.png` to your Next.js app's `public/badges/`.
2. Copy `components/BadgeUnlockModal.tsx`, `BadgeUnlockModal.module.css` and `badgeCatalog.ts` to your components folder.
3. See `components/CheckinIntegration.example.tsx` for an API-backed example. Import `BadgeUnlockQueue` and `badgeCatalog` into the check-in page.
4. The backend must return a canonical status and **newly earned** badge keys. Show the pop-up only when `status === 'checked_in'` and `newBadges.length > 0`.

Example server response:

```json
{"status":"checked_in","newBadges":["first_step"]}
```

Duplicate response:

```json
{"status":"already_recorded","newBadges":[]}
```

`newBadges` must come from verified award inserts on the server; the browser must not infer a new award from simple attendance counts. The database should enforce uniqueness per member + canonical Salat occurrence as detailed in the existing v1.1 design spec. Do not rely on a disabled button or the demonstration's local boolean to deduplicate real check-ins.

## Motion design

- Backdrop blur and gently animated rays
- Spring-in badge, overshoot and settle
- One short confetti burst, subtle glow and text fade-in
- Keyboard dismissal, focus management, `role="dialog"`
- Reduced-motion accessibility via `prefers-reduced-motion: reduce`
- Silent by default: no automatic sound or flashing
- Supports multiple server-earned badges in a queue

## Production considerations

- The sample `BadgeUnlockQueue` focuses the button and handles Escape and Tab. If the product adds more interactive elements, use a proper focus-trap/dialog primitive and test on mobile screen readers.
- When celebrations are disabled in member settings, show normal check-in feedback only.
- If an attendance record is subsequently voided, server-side reconciliation must update awarded badges; no client CSS can enforce correctness.
- Use licensed/generated original assets only, not scraped Icons8 artwork.
- Add telemetry for pop-up errors; the badge is secondary to successful check-in.
- Text and image can be replaced without changing animations.
