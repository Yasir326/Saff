import { describe, expect, it } from 'vitest';
import { diffRoster, requiresExplicitApproval, withRosterLock } from './roster-plan';

describe('roster review', () => {
  it('requires approval for a first import and a large removal', () => {
    const first = requiresExplicitApproval({
      hasAppliedSnapshot: false,
      previousRowCount: 0,
      deactivated: 0,
      loss: new Map(),
      base: new Map(),
    });
    expect(first).toBe(true);

    const drop = diffRoster(
      [
        { digest: 'a', qiadat: 'blackburn' },
        { digest: 'b', qiadat: 'blackburn' },
        { digest: 'c', qiadat: 'bolton' },
      ],
      [{ digest: 'c', qiadat: 'bolton', version: 1 }],
    );
    expect(drop.deactivated).toBe(2);
    expect(drop.added).toBe(0);
    expect(
      requiresExplicitApproval({
        hasAppliedSnapshot: true,
        previousRowCount: 3,
        deactivated: drop.deactivated,
        loss: drop.loss,
        base: drop.base,
      }),
    ).toBe(true);
  });

  it('lets a second sync job wait until the first releases the lock', async () => {
    let release: (() => void) | undefined;
    const first = withRosterLock(
      () =>
        new Promise<string>((resolve) => {
          release = () => resolve('first');
        }),
    );
    await Promise.resolve();
    await expect(withRosterLock(async () => 'second')).rejects.toThrow('roster_busy');
    release?.();
    await expect(first).resolves.toBe('first');
    await expect(withRosterLock(async () => 'third')).resolves.toBe('third');
  });
});
