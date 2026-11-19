export const QIADAT_LABEL_TO_SLUG = {
  Blackburn: 'blackburn',
  Bolton: 'bolton',
  Liverpool: 'liverpool',
  'Manchester East': 'manchester-east',
  'Manchester North': 'manchester-north',
  'Manchester South': 'manchester-south',
  'Manchester West': 'manchester-west',
  'North Wales': 'north-wales',
  'Northern Ireland': 'northern-ireland',
  Preston: 'preston',
  Stockport: 'stockport',
} as const;

export type QiadatSlug = (typeof QIADAT_LABEL_TO_SLUG)[keyof typeof QIADAT_LABEL_TO_SLUG];

export const QIADATS: { slug: QiadatSlug; label: string }[] = (
  Object.entries(QIADAT_LABEL_TO_SLUG) as [string, QiadatSlug][]
).map(([label, slug]) => ({ slug, label }));

export function isQiadatSlug(value: string): value is QiadatSlug {
  return QIADATS.some((q) => q.slug === value);
}
