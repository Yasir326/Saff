/** Icon filenames are copied to public/badges in this package. */
export type BadgeKey =
  | 'first_step'
  | 'week_one'
  | 'seven_day_steady'
  | 'early_riser'
  | 'night_light'
  | 'on_the_path'
  | 'active_together'
  | 'open_mind'
  | 'month_by_month';

export type BadgeDefinition = {
  key: BadgeKey;
  name: string;
  description: string;
  image: string;
};

export const badgeCatalog: Record<BadgeKey, BadgeDefinition> = {
  first_step: {
    key: 'first_step', name: 'First Step',
    description: 'Your first verified congregational Salat check-in.',
    image: '/badges/first_step.png',
  },
  week_one: {
    key: 'week_one', name: 'Week One',
    description: 'Congregational Salat on three days within seven days.',
    image: '/badges/week_one.png',
  },
  seven_day_steady: {
    key: 'seven_day_steady', name: 'Seven-Day Steady',
    description: 'Congregational Salat on seven consecutive days.',
    image: '/badges/seven_day_steady.png',
  },
  early_riser: {
    key: 'early_riser', name: 'Early Riser',
    description: 'Five distinct verified Fajr prayers.',
    image: '/badges/early_riser.png',
  },
  night_light: {
    key: 'night_light', name: 'Night Light',
    description: 'Five distinct verified Isha prayers.',
    image: '/badges/night_light.png',
  },
  on_the_path: {
    key: 'on_the_path', name: 'On the Path',
    description: 'Ten distinct verified Salat attendances.',
    image: '/badges/on_the_path.png',
  },
  active_together: {
    key: 'active_together', name: 'Active Together',
    description: 'Attend an SEJ activity and its congregational Salat.',
    image: '/badges/active_together.png',
  },
  open_mind: {
    key: 'open_mind', name: 'Open Mind',
    description: 'Attend two separate Tarbiyyat Q&A sessions.',
    image: '/badges/open_mind.png',
  },
  month_by_month: {
    key: 'month_by_month', name: 'Month by Month',
    description: 'Check in to Salat in three separate calendar months.',
    image: '/badges/month_by_month.png',
  },
};
