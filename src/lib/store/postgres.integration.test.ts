import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function loadLocalEnv() {
  if (process.env.DATABASE_URL) return;
  const text = readFileSync(new URL('../../../.env.local', import.meta.url), 'utf8');
  for (const line of text.split('\n')) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (!match || process.env[match[1]]) continue;
    process.env[match[1]] = match[2].replace(/^"|"$/g, '');
  }
}

loadLocalEnv();
process.env.SAFF_DATA_MODE = 'postgres';

describe('postgres integration', () => {
  it('keeps the directory private and rejects a second credit for the same prayer', async () => {
    const { getPool } = await import('./postgres');
    const { recordSalatCredits, sqlQuery, withTransaction } = await import('./sql');
    const { londonClock } = await import('../periods');
    const pool = getPool();
    const directory = await pool.query(`SELECT count(*)::int AS count FROM saff_private.qiadats`);
    expect(directory.rows[0].count).toBe(11);
    const rochdale = await pool.query(`SELECT 1 FROM saff_private.qiadats WHERE slug = 'rochdale'`);
    expect(rochdale.rowCount).toBe(0);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('SET LOCAL ROLE anon');
      await expect(client.query('SELECT count(*) FROM saff_private.members')).rejects.toThrow(/permission denied/i);
    } finally {
      await client.query('ROLLBACK');
      client.release();
    }

    const digest = createHmac('sha256', Buffer.alloc(32, 1)).update(`synthetic-test:${randomUUID()}`).digest('hex');
    const clock = londonClock();
    const time = `${String(Math.floor(clock.minutes / 60)).padStart(2, '0')}:${String(clock.minutes % 60).padStart(2, '0')}`;
    await expect(
      withTransaction(async () => {
        const member = await sqlQuery(
          `INSERT INTO saff_private.members (aims_digest, key_version) VALUES (decode($1, 'hex'), 1) RETURNING id`,
          [digest],
        );
        const memberId = String(member.rows[0].id);
        await sqlQuery(
          `INSERT INTO saff_private.memberships (member_id, qiadat, effective_from)
           VALUES ($1, 'blackburn', now() - interval '2 days')`,
          [memberId],
        );
        const venue = await sqlQuery(
          `INSERT INTO saff_private.venues (slug, label) VALUES ($1, 'Synthetic test mosque') RETURNING id`,
          [`zz-test-${randomUUID().slice(0, 8)}`],
        );
        const combined = await recordSalatCredits({
          memberId,
          venueId: String(venue.rows[0].id),
          date: clock.date,
          prayers: [
            { prayer: 'zuhr', time },
            { prayer: 'asr', time },
          ],
        });
        expect(combined.inserted).toHaveLength(2);
        expect(new Set(combined.inserted.map((row) => row.checkInGroup)).size).toBe(1);
        const first = await recordSalatCredits({
          memberId,
          venueId: String(venue.rows[0].id),
          date: clock.date,
          prayers: [{ prayer: 'isha', time }],
        });
        expect(first.inserted).toHaveLength(1);
        const second = await recordSalatCredits({
          memberId,
          venueId: String(venue.rows[0].id),
          date: clock.date,
          prayers: [{ prayer: 'isha', time }],
        });
        expect(second.inserted).toHaveLength(0);
        expect(second.existing).toHaveLength(1);
        const otherVenue = await sqlQuery(
          `INSERT INTO saff_private.venues (slug, label) VALUES ($1, 'Second synthetic mosque') RETURNING id`,
          [`zz-test-${randomUUID().slice(0, 8)}`],
        );
        const cross = await recordSalatCredits({
          memberId,
          venueId: String(otherVenue.rows[0].id),
          date: clock.date,
          prayers: [{ prayer: 'isha', time }],
        });
        expect(cross.inserted).toHaveLength(0);
        throw new Error('rollback-test');
      }),
    ).rejects.toThrow('rollback-test');

    const leftover = await pool.query(`SELECT 1 FROM saff_private.members WHERE aims_digest = decode($1, 'hex')`, [digest]);
    expect(leftover.rowCount).toBe(0);
  });
});
