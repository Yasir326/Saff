import { z } from 'zod';
import { featureFlags, getCronSecret } from '@/lib/config';
import { genericError, privateJson } from '@/lib/http';
import { buildAndApproveRelease } from '@/lib/services/release';

const bodySchema = z
  .object({
    period: z.enum(['day', 'week', 'month', 'year']).default('day'),
    prayerFilter: z.enum(['all', 'fajr', 'zuhr', 'asr', 'maghrib', 'isha']).default('all'),
    anchor: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  })
  .strict();

export async function GET(request: Request) {
  if (!featureFlags().release) return genericError(503);
  const auth = request.headers.get('authorization');
  if (auth !== `Bearer ${getCronSecret()}`) return genericError(403);
  const releases = [];
  for (const period of ['day', 'week', 'month', 'year'] as const) {
    releases.push(await buildAndApproveRelease({ period }));
  }
  return privateJson({
    count: releases.length,
    periods: releases.map((release) => release.period),
  });
}

export async function POST(request: Request) {
  if (!featureFlags().release) return genericError(503);
  const auth = request.headers.get('authorization');
  if (auth !== `Bearer ${getCronSecret()}`) return genericError(403);

  let json: unknown = {};
  try {
    json = await request.json();
  } catch {
    // empty body ok
  }
  const parsed = bodySchema.safeParse(json);
  if (!parsed.success) return genericError(400);

  const release = await buildAndApproveRelease({
    period: parsed.data.period,
    prayerFilter: parsed.data.prayerFilter,
    anchor: parsed.data.anchor,
  });
  return privateJson({
    id: release.id,
    period: release.period,
    startDate: release.startDate,
    endDate: release.endDate,
    prayerFilter: release.prayerFilter,
    asOf: release.asOf,
    revision: release.revision,
  });
}
