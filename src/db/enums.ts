import { pgEnum } from 'drizzle-orm/pg-core';

export const organizationTypeEnum = pgEnum('organization_type', [
  'UNIVERSITY',
  'INDUSTRY',
  'INTERNAL',
]);

export const userRoleEnum = pgEnum('user_role', [
  'CAPTAIN',
  'SCORER',
  'REVIEWER',
  'ADMIN',
]);

export const emailTokenPurposeEnum = pgEnum('email_token_purpose', [
  'EMAIL_VERIFY',
  'PASSWORD_RESET',
]);

export const statModeEnum = pgEnum('stat_mode', ['MANUAL', 'AUTO_COMPUTED']);

export const statComputedSourceEnum = pgEnum('stat_computed_source', [
  'PARTICIPANTS',
  'MATCHES',
  'ORGANIZATIONS',
]);

export const announcementSeverityEnum = pgEnum('announcement_severity', [
  'INFO',
  'WARNING',
  'URGENT',
]);

export const announcementAudienceEnum = pgEnum('announcement_audience', [
  'ALL',
  'CAPTAINS',
  'PUBLIC',
]);
