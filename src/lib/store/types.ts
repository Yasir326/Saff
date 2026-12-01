import type { DayKind, Prayer, PrayerSlot } from '../timetable';

export type { DayKind, Prayer, PrayerSlot };
export type SessionKind = 'salat' | 'activity' | 'qa';
export type EventKind = 'prayer' | 'sej' | 'tarbiyyat';
export type SessionStatus = 'draft' | 'open' | 'closed' | 'cancelled';
export type AttendanceStatus = 'present' | 'void';

export type MemberCohort = 'khadim' | 'tifl';
export type RegistrationSource = 'legacy_aims' | 'self_registered';

export type Member = {
  id: string; // internal UUID, not an authentication secret
  cohort: MemberCohort | null; // NULL only for unconverted legacy rows
  registrationSource: RegistrationSource;
  createdAt: string;
  registrationDisabledAt: string | null;
  guardianAttestedAt: string | null;
  /** Legacy AIMS digest retained until contract-stage purge; null for self-registered. */
  aimsDigestHex: string | null;
  keyVersion: number | null;
};

export type SaffProfile = {
  memberId: string;
  qiadat: string;
  cohort: MemberCohort;
};

export type CreateSaffProfileInput = {
  qiadat: string;
  cohort: MemberCohort;
  sessionTokenHashHex: string;
  sessionExpiresAt: Date;
  recoveryTokenHashHex: string;
  recoveryExpiresAt: Date;
  guardianAttested: boolean;
};

export type ProfileRecoveryCode = {
  memberId: string;
  tokenHashHex: string;
  createdAt: string;
  rotatedAt: string | null;
  lastRecoveredAt: string | null;
  expiresAt: string;
};

export type Membership = {
  id: string;
  memberId: string;
  qiadat: string;
  effectiveFrom: string;
  effectiveTo: string | null;
};

export type VenueType = 'mosque' | 'salat_centre' | 'community_centre';
export type VenueVerification = 'pending_verification' | 'verified' | 'rejected';

export type Venue = {
  id: string;
  slug: string;
  label: string;
  active: boolean;
  addressLine1: string;
  addressLine2: string | null;
  city: string;
  postcode: string;
  countryCode: string;
  venueType: VenueType;
  /** Administrative association only. It never credits a member's Qiadat. */
  qiadatScope: string | null;
  latitude: number | null;
  longitude: number | null;
  coordinateSource: string | null;
  coordinateCheckedAt: string | null;
  verificationStatus: VenueVerification;
  timezone: string;
  updatedAt: string | null;
};

export const UNLISTED_VENUE = {
  addressLine1: 'Address not recorded',
  addressLine2: null,
  city: 'Unlisted',
  postcode: 'M1 1AE',
  countryCode: 'GB',
  venueType: 'mosque',
  qiadatScope: null,
  latitude: null,
  longitude: null,
  coordinateSource: null,
  coordinateCheckedAt: null,
  verificationStatus: 'pending_verification',
  timezone: 'Europe/London',
  updatedAt: null,
} as const satisfies Omit<Venue, 'id' | 'slug' | 'label' | 'active'>;

export type EventRow = {
  id: string;
  venueId: string;
  kind: EventKind;
  title: string;
};

export type SalatOccurrence = {
  id: string;
  prayerDate: string;
  prayer: Prayer;
};

export type Session = {
  id: string;
  eventId: string;
  kind: SessionKind;
  salatOccurrenceId: string | null;
  startsAt: string;
  endsAt: string;
  opensAt: string;
  closesAt: string;
  status: SessionStatus;
};

export type Attendance = {
  id: string;
  receipt: string;
  memberId: string;
  sessionId: string;
  qiadat: string;
  cohort: MemberCohort | null;
  salatOccurrenceId: string | null;
  status: AttendanceStatus;
  checkedInAt: string;
  checkInGroup: string;
};

export type MemberDevice = {
  id: string;
  memberId: string;
  tokenHashHex: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedAt: string | null;
};

export type EnrolmentToken = {
  tokenHashHex: string;
  memberId: string;
  expiresAt: string;
  redeemedAt: string | null;
  issuedBy: string;
};

export type MemberBadge = {
  memberId: string;
  badgeCode: string;
  earnedAt: string;
  revokedAt: string | null;
  iteration: number;
  ruleVersion: number;
};

export type BadgeNotification = {
  id: string;
  memberId: string;
  badgeCode: string;
  iteration: number;
  createdAt: string;
  acknowledgedAt: string | null;
  cancelledAt: string | null;
};

export type MemberPreferences = {
  memberId: string;
  celebrationsEnabled: boolean;
};

export type RosterSyncRun = {
  id: string;
  startedAt: string;
  finishedAt: string | null;
  status: 'running' | 'review' | 'applied' | 'failed';
  rowCount: number | null;
  added: number | null;
  transferred: number | null;
  deactivated: number | null;
  errorCount: number | null;
  errors?: { row: number; reason: string }[];
  snapshotHash?: string;
  requiresApproval?: boolean;
  records?: { digest: string; qiadat: string; version: number }[];
};

export type Release = {
  id: string;
  period: 'day' | 'week' | 'month' | 'year' | 'event';
  startDate: string;
  endDate: string;
  prayerFilter: 'all' | Prayer;
  asOf: string;
  definitionVersion: number;
  revision: number;
  approvedAt: string;
};

export type ReleaseRow = {
  releaseId: string;
  qiadat: string;
  suppressed: boolean;
  eligible: number | null;
  participants: number | null;
  credits: number | null;
  rate: number | null;
  rank: number | null;
};

export type AuditEvent = {
  id: string;
  actorId: string | null;
  action: string;
  reasonCode: string | null;
  objectRef: string | null;
  createdAt: string;
};

export type StoreState = {
  members: Member[];
  memberships: Membership[];
  venues: Venue[];
  events: EventRow[];
  salatOccurrences: SalatOccurrence[];
  sessions: Session[];
  attendance: Attendance[];
  devices: MemberDevice[];
  enrolmentTokens: EnrolmentToken[];
  recoveryCodes: ProfileRecoveryCode[];
  badges: MemberBadge[];
  notifications: BadgeNotification[];
  preferences: MemberPreferences[];
  rosterSyncRuns: RosterSyncRun[];
  releases: Release[];
  releaseRows: ReleaseRow[];
  auditEvents: AuditEvent[];
  prayerSlots: PrayerSlot[];
  locks: Set<string>;
};
