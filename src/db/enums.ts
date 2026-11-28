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

export const divisionEnum = pgEnum('division', [
  'MENS_INDUSTRY',
  'WOMENS_INDUSTRY',
  'MENS_UNIVERSITY',
  'WOMENS_UNIVERSITY',
]);

export const teamStatusEnum = pgEnum('team_status', [
  'DRAFT',
  'PENDING_VERIFICATION',
  'CHANGES_REQUESTED',
  'APPROVED',
  'WAITLISTED',
  'REJECTED',
  'WITHDRAWN',
]);

export const playerRoleEnum = pgEnum('player_role', [
  'BATTER',
  'BOWLER',
  'ALL_ROUNDER',
  'WICKET_KEEPER',
]);

export const identifierTypeEnum = pgEnum('identifier_type', [
  'NIC',
  'UNIVERSITY_ID',
  'COMPANY_ID',
]);

export const paymentMethodEnum = pgEnum('payment_method', [
  'BANK_TRANSFER',
  'CASH_DEPOSIT',
  'ONLINE_TRANSFER',
]);

export const paymentSlipStatusEnum = pgEnum('payment_slip_status', [
  'PENDING',
  'VERIFIED',
  'REJECTED',
]);
