import { randomUUID } from 'node:crypto';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  announcements,
  auditLogs,
  drawMatches,
  drawPlaces,
  eventConfigs,
  mediaAssets,
  partners,
  paymentSlips,
  players,
  sessions,
  siteStats,
  teams,
  users,
  winners,
  type Announcement,
  type AuditLog,
  type DivisionsConfig,
  type DrawMatch,
  type DrawPlace,
  type EventConfig,
  type MediaAsset,
  type Partner,
  type PaymentSlip,
  type Player,
  type Session,
  type SiteStat,
  type Team,
  type User,
  type Winner,
} from '../../src/db/schema/index.js';
import type * as emailServiceModule from '../../src/services/email.service.js';
import { createBearerAuthHeader } from '../helpers/auth.js';

interface ReviewStore {
  users: User[];
  sessions: Session[];
  eventConfigs: EventConfig[];
  teams: Team[];
  players: Player[];
  paymentSlips: PaymentSlip[];
  siteStats: SiteStat[];
  mediaAssets: MediaAsset[];
  winners: Winner[];
  partners: Partner[];
  announcements: Announcement[];
  auditLogs: AuditLog[];
  drawMatches: DrawMatch[];
  drawPlaces: DrawPlace[];
}

const SNAKE_TO_CAMEL: Record<string, string> = {
  id: 'id',
  email: 'email',
  password_hash: 'passwordHash',
  full_name: 'fullName',
  phone: 'phone',
  organization_type: 'organizationType',
  organization_name: 'organizationName',
  role: 'role',
  email_verified_at: 'emailVerifiedAt',
  is_active: 'isActive',
  last_login_at: 'lastLoginAt',
  created_at: 'createdAt',
  updated_at: 'updatedAt',
  user_id: 'userId',
  refresh_token_hash: 'refreshTokenHash',
  user_agent: 'userAgent',
  ip_address: 'ipAddress',
  expires_at: 'expiresAt',
  revoked_at: 'revokedAt',
  edition_year: 'editionYear',
  event_name: 'eventName',
  event_start_at: 'eventStartAt',
  timezone: 'timezone',
  hero_badge_text: 'heroBadgeText',
  is_preview_mode: 'isPreviewMode',
  preview_notice_text: 'previewNoticeText',
  registration_open_at: 'registrationOpenAt',
  registration_close_at: 'registrationCloseAt',
  squad_lock_at: 'squadLockAt',
  partner_section_label: 'partnerSectionLabel',
  partner_display_year: 'partnerDisplayYear',
  venue_name: 'venueName',
  venue_map_url: 'venueMapUrl',
  contact_email: 'contactEmail',
  contact_phone: 'contactPhone',
  divisions_config: 'divisionsConfig',
  how_to_register_md: 'howToRegisterMd',
  updated_by: 'updatedBy',
  registration_code: 'registrationCode',
  captain_user_id: 'captainUserId',
  division: 'division',
  team_name: 'teamName',
  captain_name: 'captainName',
  captain_email: 'captainEmail',
  captain_phone: 'captainPhone',
  vice_captain_phone: 'viceCaptainPhone',
  status: 'status',
  fee_amount_lkr: 'feeAmountLkr',
  review_notes: 'reviewNotes',
  reviewed_by: 'reviewedBy',
  reviewed_at: 'reviewedAt',
  submitted_at: 'submittedAt',
  team_id: 'teamId',
  is_captain: 'isCaptain',
  is_substitute: 'isSubstitute',
  identifier_type: 'identifierType',
  identifier_number: 'identifierNumber',
  jersey_number: 'jerseyNumber',
  tshirt_size: 'tshirtSize',
  uploaded_by: 'uploadedBy',
  file_key: 'fileKey',
  file_mime_type: 'fileMimeType',
  file_size_bytes: 'fileSizeBytes',
  bank_name: 'bankName',
  payment_method: 'paymentMethod',
  reference_number: 'referenceNumber',
  paid_amount_lkr: 'paidAmountLkr',
  paid_at: 'paidAt',
  reviewer_notes: 'reviewerNotes',
  key: 'key',
  label: 'label',
  manual_value: 'manualValue',
  suffix: 'suffix',
  background_image_url: 'backgroundImageUrl',
  mode: 'mode',
  computed_source: 'computedSource',
  sort_order: 'sortOrder',
  is_published: 'isPublished',
  published_at: 'publishedAt',
  target_audience: 'targetAudience',
  actor_user_id: 'actorUserId',
  action: 'action',
  entity_type: 'entityType',
  entity_id: 'entityId',
  before_state: 'beforeState',
  after_state: 'afterState',
};

const dialect = new PgDialect();

function stripOuterParens(expr: string): string {
  let trimmed = expr.trim();
  while (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    let depth = 0;
    let wrapsWhole = true;
    for (let i = 0; i < trimmed.length; i++) {
      if (trimmed[i] === '(') depth++;
      else if (trimmed[i] === ')') depth--;
      if (depth === 0 && i < trimmed.length - 1) {
        wrapsWhole = false;
        break;
      }
    }
    if (!wrapsWhole) break;
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function splitTopLevel(sqlText: string, keyword: ' and ' | ' or '): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  const lower = sqlText.toLowerCase();

  for (let i = 0; i < sqlText.length; i++) {
    const ch = sqlText[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0 && lower.startsWith(keyword, i)) {
      parts.push(sqlText.slice(start, i));
      i += keyword.length - 1;
      start = i + 1;
    }
  }
  parts.push(sqlText.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}

function resolveColKey(lhs: string): string {
  const parts = lhs.trim().split('.');
  const rawCol = (parts[parts.length - 1] ?? lhs).replace(/"/g, '').trim();
  return SNAKE_TO_CAMEL[rawCol] ?? rawCol;
}

function compareValues(actual: unknown, expected: unknown, op: '=' | '<=' | '>'): boolean {
  if (op === '=') {
    return actual === expected;
  }
  if (actual instanceof Date || expected instanceof Date) {
    const actualMs = actual instanceof Date ? actual.getTime() : new Date(String(actual)).getTime();
    const expectedMs =
      expected instanceof Date ? expected.getTime() : new Date(String(expected)).getTime();
    return op === '<=' ? actualMs <= expectedMs : actualMs > expectedMs;
  }
  return op === '<=' ? Number(actual) <= Number(expected) : Number(actual) > Number(expected);
}

function evalExpression(
  row: Record<string, unknown>,
  rawExpr: string,
  params: unknown[],
): boolean {
  const expr = stripOuterParens(rawExpr);
  if (!expr) return true;

  const orParts = splitTopLevel(expr, ' or ');
  if (orParts.length > 1) {
    return orParts.some((part) => evalExpression(row, part, params));
  }

  const andParts = splitTopLevel(expr, ' and ');
  if (andParts.length > 1) {
    return andParts.every((part) => evalExpression(row, part, params));
  }

  const isNullMatch = expr.match(/^(.+?)\s+is\s+null$/i);
  if (isNullMatch?.[1]) {
    const key = resolveColKey(isNullMatch[1]);
    return row[key] === null || row[key] === undefined;
  }

  const isNotNullMatch = expr.match(/^(.+?)\s+is\s+not\s+null$/i);
  if (isNotNullMatch?.[1]) {
    const key = resolveColKey(isNotNullMatch[1]);
    return row[key] !== null && row[key] !== undefined;
  }

  const inMatch = expr.match(/^(.+?)\s+in\s+\(([^)]+)\)$/i);
  if (inMatch?.[1] && inMatch[2]) {
    const key = resolveColKey(inMatch[1]);
    const placeholders = inMatch[2]
      .split(',')
      .map((token) => Number(token.trim().replace(/^\$/, '')) - 1);
    const allowed = placeholders.map((idx) => params[idx]);
    return allowed.includes(row[key]);
  }

  const ilikeMatch = expr.match(/^(.+?)\s+ilike\s+\$(\d+)$/i);
  if (ilikeMatch?.[1] && ilikeMatch[2]) {
    const key = resolveColKey(ilikeMatch[1]);
    const rawPattern = String(params[Number(ilikeMatch[2]) - 1] ?? '');
    const needle = rawPattern.replace(/^%|%$/g, '').toLowerCase();
    const val = row[key];
    return typeof val === 'string' && val.toLowerCase().includes(needle);
  }

  const lowerMatch = expr.match(/^lower\((.+)\)\s*=\s*\$(\d+)$/i);
  if (lowerMatch?.[1] && lowerMatch[2]) {
    const value = row[resolveColKey(lowerMatch[1])];
    return typeof value === 'string' && value.toLowerCase() === params[Number(lowerMatch[2]) - 1];
  }

  const notEqualMatch = expr.match(/^(.+?)\s*<>\s*\$(\d+)$/);
  if (notEqualMatch?.[1] && notEqualMatch[2]) {
    return row[resolveColKey(notEqualMatch[1])] !== params[Number(notEqualMatch[2]) - 1];
  }

  const cmpMatch = expr.match(/^(.+?)\s*(=|<=|>)\s*\$(\d+)$/);
  if (cmpMatch?.[1] && cmpMatch[2] && cmpMatch[3]) {
    const key = resolveColKey(cmpMatch[1]);
    const expected = params[Number(cmpMatch[3]) - 1];
    return compareValues(row[key], expected, cmpMatch[2] as '=' | '<=' | '>');
  }

  return true;
}

function matchesWhere(row: Record<string, unknown>, whereSql?: SQL): boolean {
  if (!whereSql) return true;
  const { sql: querySql, params } = dialect.sqlToQuery(whereSql);
  return evalExpression(row, querySql, params);
}

const sampleDivisionsConfig: DivisionsConfig = {
  MENS_INDUSTRY: {
    enabled: true,
    label: "Men's Industry",
    feeAmountLkr: 25000,
    maxTeams: 2,
    minSquadSize: 6,
    maxSquadSize: 8,
    oversPerInnings: 5,
  },
  WOMENS_INDUSTRY: {
    enabled: true,
    label: "Women's Industry",
    feeAmountLkr: 20000,
    maxTeams: 16,
    minSquadSize: 6,
    maxSquadSize: 8,
    oversPerInnings: 5,
  },
  MENS_UNIVERSITY: {
    enabled: true,
    label: "Men's University",
    feeAmountLkr: 10000,
    maxTeams: 32,
    minSquadSize: 6,
    maxSquadSize: 8,
    oversPerInnings: 5,
  },
  WOMENS_UNIVERSITY: {
    enabled: true,
    label: "Women's University",
    feeAmountLkr: 8000,
    maxTeams: 16,
    minSquadSize: 6,
    maxSquadSize: 8,
    oversPerInnings: 5,
  },
};

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const REVIEWER_ID = '22222222-2222-4222-8222-222222222222';
const CAPTAIN_ID = '33333333-3333-4333-8333-333333333333';
const SCORER_ID = '44444444-4444-4444-8444-444444444444';

const TEAM_PENDING_1_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const TEAM_PENDING_2_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const TEAM_PENDING_3_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
const TEAM_APPROVED_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4';
const TEAM_DRAFT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5';
const TEAM_WAITLISTED_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa6';

const SLIP_1_OLD_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const SLIP_1_NEW_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2';
const SLIP_2_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3';
const SLIP_3_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4';

function makePlayersForTeam(teamId: string, count: number, prefix: string): Player[] {
  const now = new Date('2026-11-10T10:00:00.000Z');
  return Array.from({ length: count }, (_, idx) => ({
    id: randomUUID(),
    teamId,
    fullName: `${prefix} Player ${idx + 1}`,
    role: idx === 0 ? 'ALL_ROUNDER' : 'BATTER',
    isCaptain: idx === 0,
    isSubstitute: idx >= 6,
    identifierType: 'NIC',
    identifierNumber: `1999000${prefix}${idx}`,
    jerseyNumber: idx + 1,
    tshirtSize: 'M',
    createdAt: new Date(now.getTime() + idx * 1000),
    updatedAt: now,
  }));
}

function createInitialStore(): ReviewStore {
  const now = new Date('2026-11-10T10:00:00.000Z');
  return {
    users: [
      {
        id: ADMIN_ID,
        email: 'admin@fitsixes.lk',
        passwordHash: 'hash',
        fullName: 'Tournament Admin',
        phone: '+94770000001',
        organizationType: 'INTERNAL',
        organizationName: 'FIT Committee',
        isPartner: false,
        role: 'ADMIN',
        emailVerifiedAt: now,
        isActive: true,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: REVIEWER_ID,
        email: 'reviewer@fitsixes.lk',
        passwordHash: 'hash',
        fullName: 'Committee Reviewer',
        phone: '+94770000002',
        organizationType: 'INTERNAL',
        organizationName: 'FIT Committee',
        isPartner: false,
        role: 'REVIEWER',
        emailVerifiedAt: now,
        isActive: true,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: CAPTAIN_ID,
        email: 'captain@wso2.com',
        passwordHash: 'hash',
        fullName: 'Kamal Perera',
        phone: '+94770000003',
        organizationType: 'INDUSTRY',
        organizationName: 'WSO2',
        isPartner: false,
        role: 'CAPTAIN',
        emailVerifiedAt: now,
        isActive: true,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: SCORER_ID,
        email: 'scorer@fitsixes.lk',
        passwordHash: 'hash',
        fullName: 'Match Scorer',
        phone: '+94770000004',
        organizationType: 'INTERNAL',
        organizationName: 'FIT Committee',
        isPartner: false,
        role: 'SCORER',
        emailVerifiedAt: now,
        isActive: true,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      },
    ],
    sessions: [],
    eventConfigs: [
      {
        id: '66666666-6666-4666-8666-666666666661',
        editionYear: 2026,
        eventName: 'FIT Sixes 2K26',
        eventStartAt: new Date('2026-12-20T08:00:00+05:30'),
        timezone: 'Asia/Colombo',
        heroBadgeText: 'Dec 20, 2026',
        isPreviewMode: false,
        previewNoticeText: 'Design preview, not the live site',
        registrationOpenAt: new Date(Date.now() - 86_400_000),
        registrationCloseAt: new Date(Date.now() + 86_400_000),
        squadLockAt: new Date(Date.now() + 2 * 86_400_000),
        partnerSectionLabel: 'Our 2025 partners',
        partnerDisplayYear: 2025,
        venueName: 'University of Moratuwa Grounds',
        venueMapUrl: null,
        contactEmail: 'info@fitsixes.lk',
        contactPhone: '+94770000000',
        divisionsConfig: sampleDivisionsConfig,
        howToRegisterMd: '## Steps',
        isActive: true,
        updatedBy: ADMIN_ID,
        updatedAt: now,
      },
    ],
    teams: [
      {
        id: TEAM_PENDING_1_ID,
        editionYear: 2026,
        registrationCode: null,
        captainUserId: CAPTAIN_ID,
        division: 'MENS_INDUSTRY',
        teamName: 'WSO2 Strikers',
        organizationName: 'WSO2',
        captainName: 'Kamal Perera',
        captainEmail: 'captain@wso2.com',
        captainPhone: '+94770000003',
        viceCaptainPhone: null,
        status: 'PENDING_VERIFICATION',
        feeAmountLkr: 25000,
        registrationGroupId: null,
        registrationPlan: null,
        planTotalLkr: null,
        pendingChanges: null,
        reviewNotes: null,
        reviewedBy: null,
        reviewedAt: null,
        submittedAt: new Date('2026-11-11T10:00:00.000Z'),
        createdAt: new Date('2026-11-11T09:00:00.000Z'),
        updatedAt: new Date('2026-11-11T10:00:00.000Z'),
      },
      {
        id: TEAM_PENDING_2_ID,
        editionYear: 2026,
        registrationCode: null,
        captainUserId: CAPTAIN_ID,
        division: 'MENS_INDUSTRY',
        teamName: 'Sysco Titans',
        organizationName: 'Sysco LABS',
        captainName: 'Nimal Silva',
        captainEmail: 'nimal@sysco.com',
        captainPhone: '+94770000010',
        viceCaptainPhone: null,
        status: 'PENDING_VERIFICATION',
        feeAmountLkr: 25000,
        registrationGroupId: null,
        registrationPlan: null,
        planTotalLkr: null,
        pendingChanges: null,
        reviewNotes: null,
        reviewedBy: null,
        reviewedAt: null,
        submittedAt: new Date('2026-11-12T10:00:00.000Z'),
        createdAt: new Date('2026-11-12T09:00:00.000Z'),
        updatedAt: new Date('2026-11-12T10:00:00.000Z'),
      },
      {
        id: TEAM_PENDING_3_ID,
        editionYear: 2026,
        registrationCode: null,
        captainUserId: CAPTAIN_ID,
        division: 'MENS_INDUSTRY',
        teamName: 'IFS Chargers',
        organizationName: 'IFS',
        captainName: 'Kasun Fernando',
        captainEmail: 'kasun@ifs.com',
        captainPhone: '+94770000011',
        viceCaptainPhone: null,
        status: 'PENDING_VERIFICATION',
        feeAmountLkr: 25000,
        registrationGroupId: null,
        registrationPlan: null,
        planTotalLkr: null,
        pendingChanges: null,
        reviewNotes: null,
        reviewedBy: null,
        reviewedAt: null,
        submittedAt: new Date('2026-11-13T10:00:00.000Z'),
        createdAt: new Date('2026-11-13T09:00:00.000Z'),
        updatedAt: new Date('2026-11-13T10:00:00.000Z'),
      },
      {
        id: TEAM_APPROVED_ID,
        editionYear: 2026,
        registrationCode: 'FS26-WI-001',
        captainUserId: CAPTAIN_ID,
        division: 'WOMENS_INDUSTRY',
        teamName: 'WSO2 Falcons',
        organizationName: 'WSO2',
        captainName: 'Amaya Perera',
        captainEmail: 'amaya@wso2.com',
        captainPhone: '+94770000012',
        viceCaptainPhone: null,
        status: 'APPROVED',
        feeAmountLkr: 20000,
        registrationGroupId: null,
        registrationPlan: null,
        planTotalLkr: null,
        pendingChanges: null,
        reviewNotes: 'Approved earlier',
        reviewedBy: REVIEWER_ID,
        reviewedAt: now,
        submittedAt: now,
        createdAt: new Date('2026-11-10T08:00:00.000Z'),
        updatedAt: now,
      },
      {
        id: TEAM_DRAFT_ID,
        editionYear: 2026,
        registrationCode: null,
        captainUserId: CAPTAIN_ID,
        division: 'MENS_UNIVERSITY',
        teamName: 'UoM Mavericks',
        organizationName: 'University of Moratuwa',
        captainName: 'Dilshan Perera',
        captainEmail: 'dilshan@uom.lk',
        captainPhone: '+94770000013',
        viceCaptainPhone: null,
        status: 'DRAFT',
        feeAmountLkr: 10000,
        registrationGroupId: null,
        registrationPlan: null,
        planTotalLkr: null,
        pendingChanges: null,
        reviewNotes: null,
        reviewedBy: null,
        reviewedAt: null,
        submittedAt: null,
        createdAt: new Date('2026-11-14T08:00:00.000Z'),
        updatedAt: now,
      },
      {
        id: TEAM_WAITLISTED_ID,
        editionYear: 2026,
        registrationCode: null,
        captainUserId: CAPTAIN_ID,
        division: 'MENS_UNIVERSITY',
        teamName: 'UCSC Knights',
        organizationName: 'UCSC',
        captainName: 'Ruwan Silva',
        captainEmail: 'ruwan@ucsc.lk',
        captainPhone: '+94770000014',
        viceCaptainPhone: null,
        status: 'WAITLISTED',
        feeAmountLkr: 10000,
        registrationGroupId: null,
        registrationPlan: null,
        planTotalLkr: null,
        pendingChanges: null,
        reviewNotes: 'Waitlisted pending slot',
        reviewedBy: REVIEWER_ID,
        reviewedAt: now,
        submittedAt: now,
        createdAt: new Date('2026-11-15T08:00:00.000Z'),
        updatedAt: now,
      },
    ],
    players: [
      ...makePlayersForTeam(TEAM_PENDING_1_ID, 6, 'P1'),
      ...makePlayersForTeam(TEAM_PENDING_2_ID, 7, 'P2'),
      ...makePlayersForTeam(TEAM_APPROVED_ID, 6, 'AP'),
      ...makePlayersForTeam(TEAM_DRAFT_ID, 8, 'DR'),
    ],
    paymentSlips: [
      {
        id: SLIP_1_OLD_ID,
        teamId: TEAM_PENDING_1_ID,
        uploadedBy: CAPTAIN_ID,
        fileKey: `slips/2026/${TEAM_PENDING_1_ID}/${SLIP_1_OLD_ID}.jpg`,
        fileMimeType: 'image/jpeg',
        fileSizeBytes: 120000,
        bankName: 'BOC',
        paymentMethod: 'BANK_TRANSFER',
        referenceNumber: 'REF-OLD-001',
        paidAmountLkr: 25000,
        paidAt: new Date('2026-11-10T09:00:00.000Z'),
        status: 'REJECTED',
        reviewerNotes: 'Blurry image',
        reviewedBy: REVIEWER_ID,
        reviewedAt: new Date('2026-11-10T12:00:00.000Z'),
        createdAt: new Date('2026-11-10T09:05:00.000Z'),
      },
      {
        id: SLIP_1_NEW_ID,
        teamId: TEAM_PENDING_1_ID,
        uploadedBy: CAPTAIN_ID,
        fileKey: `slips/2026/${TEAM_PENDING_1_ID}/${SLIP_1_NEW_ID}.pdf`,
        fileMimeType: 'application/pdf',
        fileSizeBytes: 245000,
        bankName: 'Commercial Bank',
        paymentMethod: 'ONLINE_TRANSFER',
        referenceNumber: 'REF-NEW-002',
        paidAmountLkr: 25000,
        paidAt: new Date('2026-11-11T09:30:00.000Z'),
        status: 'PENDING',
        reviewerNotes: null,
        reviewedBy: null,
        reviewedAt: null,
        createdAt: new Date('2026-11-11T09:35:00.000Z'),
      },
      {
        id: SLIP_2_ID,
        teamId: TEAM_PENDING_2_ID,
        uploadedBy: CAPTAIN_ID,
        fileKey: `slips/2026/${TEAM_PENDING_2_ID}/${SLIP_2_ID}.png`,
        fileMimeType: 'image/png',
        fileSizeBytes: 180000,
        bankName: 'Sampath Bank',
        paymentMethod: 'BANK_TRANSFER',
        referenceNumber: 'REF-SYSCO-001',
        paidAmountLkr: 25000,
        paidAt: new Date('2026-11-12T09:30:00.000Z'),
        status: 'PENDING',
        reviewerNotes: null,
        reviewedBy: null,
        reviewedAt: null,
        createdAt: new Date('2026-11-12T09:35:00.000Z'),
      },
      {
        id: SLIP_3_ID,
        teamId: TEAM_PENDING_3_ID,
        uploadedBy: CAPTAIN_ID,
        fileKey: `slips/2026/${TEAM_PENDING_3_ID}/${SLIP_3_ID}.png`,
        fileMimeType: 'image/png',
        fileSizeBytes: 180000,
        bankName: 'HNB',
        paymentMethod: 'CASH_DEPOSIT',
        referenceNumber: 'REF-IFS-001',
        paidAmountLkr: 25000,
        paidAt: new Date('2026-11-13T09:30:00.000Z'),
        status: 'PENDING',
        reviewerNotes: null,
        reviewedBy: null,
        reviewedAt: null,
        createdAt: new Date('2026-11-13T09:35:00.000Z'),
      },
    ],
    siteStats: [
      {
        id: '55555555-5555-4555-8555-555555555551',
        key: 'participants',
        label: 'Participants',
        manualValue: 999,
        suffix: '+',
        backgroundImageUrl: 'https://cdn.fitsixes.lk/stats/participants.webp',
        mode: 'AUTO_COMPUTED',
        computedSource: 'PARTICIPANTS',
        sortOrder: 1,
        isPublished: true,
      },
      {
        id: '55555555-5555-4555-8555-555555555552',
        key: 'organizations',
        label: 'Organizations',
        manualValue: 88,
        suffix: '+',
        backgroundImageUrl: 'https://cdn.fitsixes.lk/stats/orgs.webp',
        mode: 'AUTO_COMPUTED',
        computedSource: 'ORGANIZATIONS',
        sortOrder: 2,
        isPublished: true,
      },
      {
        id: '55555555-5555-4555-8555-555555555553',
        key: 'matches',
        label: 'Matches',
        manualValue: 50,
        suffix: '+',
        backgroundImageUrl: 'https://cdn.fitsixes.lk/stats/matches.webp',
        mode: 'AUTO_COMPUTED',
        computedSource: 'MATCHES',
        sortOrder: 3,
        isPublished: true,
      },
    ],
    mediaAssets: [],
    winners: [],
    partners: [],
    announcements: [],
    auditLogs: [],
    drawMatches: [],
    drawPlaces: [],
  };
}

let store: ReviewStore = createInitialStore();
const advisoryLockKeys: string[] = [];
const revalidationCalls: string[][] = [];
const sentApprovedEmails: Array<{ to: string; teamName: string; registrationCode: string }> = [];
const sentChangesEmails: Array<{ to: string; teamName: string; notes: string }> = [];
const sentRejectedEmails: Array<{ to: string; teamName: string; notes: string }> = [];

function getTableRows(table: unknown): Record<string, unknown>[] {
  if (table === users) return store.users as unknown as Record<string, unknown>[];
  if (table === sessions) return store.sessions as unknown as Record<string, unknown>[];
  if (table === eventConfigs) return store.eventConfigs as unknown as Record<string, unknown>[];
  if (table === teams) return store.teams as unknown as Record<string, unknown>[];
  if (table === players) return store.players as unknown as Record<string, unknown>[];
  if (table === paymentSlips) return store.paymentSlips as unknown as Record<string, unknown>[];
  if (table === siteStats) return store.siteStats as unknown as Record<string, unknown>[];
  if (table === mediaAssets) return store.mediaAssets as unknown as Record<string, unknown>[];
  if (table === winners) return store.winners as unknown as Record<string, unknown>[];
  if (table === partners) return store.partners as unknown as Record<string, unknown>[];
  if (table === announcements) return store.announcements as unknown as Record<string, unknown>[];
  if (table === auditLogs) return store.auditLogs as unknown as Record<string, unknown>[];
  if (table === drawMatches) return store.drawMatches as unknown as Record<string, unknown>[];
  if (table === drawPlaces) return store.drawPlaces as unknown as Record<string, unknown>[];
  throw new Error('Unsupported table in admin review DB mock');
}

function createExecutor() {
  return {
    execute: async (query: SQL) => {
      const { sql: rawSql, params } = dialect.sqlToQuery(query);
      if (rawSql.includes('pg_advisory_xact_lock')) {
        advisoryLockKeys.push(String(params[0] ?? ''));
      }
      return [{ '?column?': 1 }];
    },
    select: (fields?: Record<string, unknown>) => ({
      from: (table: unknown) => {
        let joinedTable: unknown;
        let whereClause: SQL | undefined;
        let limitValue: number | undefined;
        let offsetValue: number | undefined;

        const run = () => {
          const isCount = Boolean(fields && 'count' in fields);
          if (joinedTable === teams && table === players) {
            const approvedTeamRows = store.teams.filter((t) =>
              matchesWhere(t as unknown as Record<string, unknown>, whereClause),
            );
            const approvedTeamIds = new Set(approvedTeamRows.map((t) => t.id));
            const matchingPlayers = store.players.filter((p) => approvedTeamIds.has(p.teamId));
            return isCount ? [{ count: matchingPlayers.length }] : matchingPlayers;
          }

          const rows = getTableRows(table).filter((r) => matchesWhere(r, whereClause));

          if (isCount) {
            const countSql = fields?.count ? dialect.sqlToQuery(fields.count as SQL).sql : '';
            if (table === teams && countSql.toLowerCase().includes('distinct')) {
              const distinctOrgs = new Set(rows.map((r) => String(r.organizationName ?? '')));
              return [{ count: distinctOrgs.size }];
            }
            return [{ count: rows.length }];
          }

          const start = offsetValue ?? 0;
          const end = limitValue !== undefined ? start + limitValue : undefined;
          return rows.slice(start, end).map((r) => ({ ...r }));
        };

        const chain: Record<string, unknown> = {
          innerJoin(target: unknown, _on: SQL) {
            joinedTable = target;
            return chain;
          },
          where(cond: SQL) {
            whereClause = cond;
            return chain;
          },
          orderBy(..._cols: unknown[]) {
            return chain;
          },
          limit(n: number) {
            limitValue = n;
            return chain;
          },
          offset(n: number) {
            offsetValue = n;
            return chain;
          },
          then(
            onFulfilled: (value: unknown) => unknown,
            onRejected?: (reason: unknown) => unknown,
          ) {
            return Promise.resolve(run()).then(onFulfilled, onRejected);
          },
        };

        return chain;
      },
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown> | Record<string, unknown>[]) => {
        const items = Array.isArray(values) ? values : [values];
        const rows = getTableRows(table);
        const now = new Date();
        const inserted: Record<string, unknown>[] = [];

        for (const item of items) {
          const row: Record<string, unknown> = {
            id: randomUUID(),
            createdAt: now,
            ...item,
          };
          rows.push(row);
          inserted.push({ ...row });
        }

        return {
          returning: () => Promise.resolve(inserted),
        };
      },
    }),
    delete: (table: unknown) => ({
      where: (cond: SQL) => {
        const rows = getTableRows(table);
        const deleted = rows.filter((row) => matchesWhere(row, cond));
        for (const row of deleted) rows.splice(rows.indexOf(row), 1);
        return { returning: () => Promise.resolve(deleted) };
      },
    }),
    update: (table: unknown) => ({
      set: (updates: Record<string, unknown>) => ({
        where: (cond: SQL) => {
          const rows = getTableRows(table);
          const updated: Record<string, unknown>[] = [];
          for (const row of rows) {
            if (matchesWhere(row, cond)) {
              Object.assign(row, updates);
              updated.push({ ...row });
            }
          }
          return {
            returning: () => Promise.resolve(updated),
          };
        },
      }),
    }),
  };
}

vi.mock('../../src/db/index.js', () => {
  const db = createExecutor();
  return {
    db,
    withTransaction: async <T>(fn: (tx: ReturnType<typeof createExecutor>) => Promise<T>) => {
      const snapshot: ReviewStore = {
        ...store,
        teams: store.teams.map((t) => ({ ...t })),
        players: store.players.map((p) => ({ ...p })),
        paymentSlips: store.paymentSlips.map((s) => ({ ...s })),
        auditLogs: store.auditLogs.map((a) => ({ ...a })),
        drawMatches: store.drawMatches.map((m) => ({ ...m })),
        drawPlaces: store.drawPlaces.map((m) => ({ ...m })),
      };
      try {
        return await fn(createExecutor());
      } catch (err) {
        store = snapshot;
        throw err;
      }
    },
    pingDatabase: vi.fn().mockResolvedValue(undefined),
  };
});

vi.mock('../../src/services/revalidation.service.js', () => ({
  triggerRevalidation: vi.fn(async (tags: string[]) => {
    revalidationCalls.push(tags);
    return true;
  }),
}));

vi.mock('../../src/services/email.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof emailServiceModule>();
  return {
    ...actual,
    sendTeamApprovedEmail: vi.fn(async (params) => {
      sentApprovedEmails.push({
        to: params.to,
        teamName: params.teamName,
        registrationCode: params.registrationCode,
      });
      return { delivered: true, provider: 'console' as const };
    }),
    sendTeamChangesRequestedEmail: vi.fn(async (params) => {
      sentChangesEmails.push({
        to: params.to,
        teamName: params.teamName,
        notes: params.notes,
      });
      return { delivered: true, provider: 'console' as const };
    }),
    sendTeamRejectedEmail: vi.fn(async (params) => {
      sentRejectedEmails.push({
        to: params.to,
        teamName: params.teamName,
        notes: params.notes,
      });
      return { delivered: true, provider: 'console' as const };
    }),
  };
});

const { buildApp } = await import('../../src/app.js');

describe('Admin Team Review Queue & Live Stats (/api/v1/admin/teams*)', () => {
  let app: FastifyInstance;
  let adminAuth: string;
  let reviewerAuth: string;
  let captainAuth: string;
  let scorerAuth: string;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();

    adminAuth = (await createBearerAuthHeader({ userId: ADMIN_ID, role: 'ADMIN' })).authorization;
    reviewerAuth = (await createBearerAuthHeader({ userId: REVIEWER_ID, role: 'REVIEWER' }))
      .authorization;
    captainAuth = (await createBearerAuthHeader({ userId: CAPTAIN_ID, role: 'CAPTAIN' }))
      .authorization;
    scorerAuth = (await createBearerAuthHeader({ userId: SCORER_ID, role: 'SCORER' }))
      .authorization;
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    store = createInitialStore();
    advisoryLockKeys.length = 0;
    revalidationCalls.length = 0;
    sentApprovedEmails.length = 0;
    sentChangesEmails.length = 0;
    sentRejectedEmails.length = 0;
  });

  describe('Opponent draw (/api/v1/admin/draw)', () => {
    const addTeams = (count: number, changes: Partial<Team> = {}) => {
      const base = store.teams[0]!;
      const added = Array.from({ length: count }, (_, i) => ({
        ...base,
        id: randomUUID(),
        captainUserId: randomUUID(),
        organizationName: `Org ${randomUUID()}`,
        teamName: `Draw ${changes.division ?? ''} ${changes.status ?? ''} ${i}`,
        division: 'WOMENS_UNIVERSITY' as const,
        status: 'APPROVED' as const,
        ...changes,
      }));
      store.teams.push(...added);
      return added.map((team) => team.id);
    };
    let calls = 0;
    const call = (method: 'GET' | 'POST' | 'DELETE', path = '', payload?: object) =>
      app.inject({
        method,
        url: `/api/v1/admin/draw${path}`,
        headers: { authorization: adminAuth },
        payload,
        remoteAddress: `10.1.${calls >> 8}.${calls++ & 255}`, // no shared rate limit
      });
    const undrawn = async () =>
      (await call('GET')).json().data.undrawnTeams.map((team: { id: string }) => team.id);

    beforeEach(() => {
      store.teams = store.teams.filter((team) => team.status !== 'APPROVED');
    });

    it('is only for admins', async () => {
      for (const authorization of [reviewerAuth, captainAuth]) {
        for (const method of ['GET', 'POST', 'DELETE'] as const) {
          const res = await app.inject({ method, url: '/api/v1/admin/draw', headers: { authorization } });
          expect(res.statusCode).toBe(403);
        }
      }
    });

    it('draws every team once, only against approved teams', async () => {
      const ids = addTeams(5);
      addTeams(2, { status: 'PENDING_VERIFICATION' });
      addTeams(2, { division: 'MENS_UNIVERSITY' });

      const drawn: string[] = [];
      for (let i = 0; i < 2; i++) {
        const teamId = ids.find((id) => !drawn.includes(id))!;
        const res = await call('POST', '', { teamId });
        expect(res.statusCode).toBe(201);
        const match = res.json().data;
        expect(match).toMatchObject({ division: 'WOMENS_UNIVERSITY', teamA: { id: teamId } });
        expect(ids).toContain(match.teamB.id);
        drawn.push(match.teamA.id, match.teamB.id);
      }
      expect(new Set(drawn).size).toBe(4);

      // Five teams: the last one has nobody left to play.
      const last = ids.find((id) => !drawn.includes(id))!;
      const none = await call('POST', '', { teamId: last });
      expect(none.statusCode).toBe(409);
      expect(none.json().error.code).toBe('NO_OPPONENTS_LEFT');

      const again = await call('POST', '', { teamId: drawn[0] });
      expect(again.json().error.code).toBe('TEAM_ALREADY_DRAWN');
      expect((await call('GET')).json().data.matches).toHaveLength(2);
      expect(await undrawn()).toContain(last);
      expect(await undrawn()).not.toContain(drawn[0]);
    });

    it('picks at random from companies and universities, never from the other gender', async () => {
      const ids = [...addTeams(2), ...addTeams(2, { division: 'WOMENS_INDUSTRY' })];
      addTeams(2, { division: 'MENS_INDUSTRY' });
      const picked = new Set<string>();
      for (let i = 0; i < 30; i++) {
        const match = (await call('POST', '', { teamId: ids[0] })).json().data;
        picked.add(match.teamB.id);
        expect((await call('DELETE', `/${match.id}`)).statusCode).toBe(204);
      }
      expect(picked).toEqual(new Set(ids.slice(1)));
    });

    it('never pairs two teams of one company, and never leaves them as the last pair', async () => {
      const company = (organizationName: string, changes: Partial<Team> = {}) =>
        addTeams(1, { division: 'WOMENS_INDUSTRY', organizationName, ...changes })[0]!;
      const plan = randomUUID();
      for (let round = 0; round < 8; round++) {
        store.teams = store.teams.filter((team) => team.status !== 'APPROVED');
        store.drawMatches = [];
        const pairs = [
          [company('OKLO Private Limited'), company('oklo (Pvt) Ltd')],
          [
            company('Renamed A', { registrationGroupId: plan }),
            company('Renamed B', { registrationGroupId: plan }),
          ],
        ];
        // The teams without a colleague are drawn first, which is the risky order.
        const others = [...addTeams(1), company('Single')];
        for (const teamId of [...others, ...pairs.flat()]) {
          if (!(await undrawn()).includes(teamId)) continue;
          expect((await call('POST', '', { teamId })).statusCode).toBe(201);
        }
        expect(store.drawMatches).toHaveLength(3);
        for (const [a, b] of pairs) {
          expect(
            store.drawMatches.some((m) => [a, b].includes(m.teamAId) && [a, b].includes(m.teamBId)),
          ).toBe(false);
        }
      }
    });

    it('says there is nobody left when only one company remains', async () => {
      const ids = addTeams(2, { division: 'WOMENS_INDUSTRY', organizationName: 'OKLO' });
      const res = await call('POST', '', { teamId: ids[0] });
      expect(res.json().error.code).toBe('NO_OPPONENTS_LEFT');
      const { undrawnTeams } = (await call('GET')).json().data;
      expect(undrawnTeams.map((team: { opponentIds: string[] }) => team.opponentIds)).toEqual([[], []]);
    });

    it('lets two teams of one university play each other', async () => {
      const ids = addTeams(2, { organizationName: 'University of Moratuwa' });
      expect((await call('POST', '', { teamId: ids[0] })).statusCode).toBe(201);
    });

    it('rejects teams that are not approved or do not exist', async () => {
      const [pending] = addTeams(1, { status: 'PENDING_VERIFICATION' });
      expect((await call('POST', '', { teamId: pending })).json().error.code).toBe('TEAM_NOT_APPROVED');
      expect((await call('POST', '', { teamId: randomUUID() })).statusCode).toBe(404);
      expect((await call('DELETE', `/${randomUUID()}`)).statusCode).toBe(404);
    });

    it('undoes one match, and clears the women without touching the men', async () => {
      const women = [...addTeams(2), ...addTeams(2, { division: 'WOMENS_INDUSTRY' })];
      const men = addTeams(2, { division: 'MENS_UNIVERSITY' });
      const first = (await call('POST', '', { teamId: women[0] })).json().data;
      store.drawMatches.push({ ...store.drawMatches[0]!, id: randomUUID(), division: 'MENS_UNIVERSITY', teamAId: men[0]!, teamBId: men[1]! });

      await call('DELETE', `/${first.id}`);
      expect(await undrawn()).toEqual(expect.arrayContaining(women));

      await call('POST', '', { teamId: women[3] });
      expect((await call('DELETE', '?category=WOMENS')).statusCode).toBe(204);
      expect(store.drawMatches.map((match) => match.division)).toEqual(['MENS_UNIVERSITY']);
      expect((await call('DELETE')).statusCode).toBe(400);
      expect(store.auditLogs.map((log) => log.action)).toEqual([
        'DRAW_MATCH_CREATED',
        'DRAW_MATCH_DELETED',
        'DRAW_MATCH_CREATED',
        'DRAW_MATCH_DELETED',
      ]);
    });
  });

  describe("Men's group draw (/api/v1/admin/draw/groups)", () => {
    const addTeams = (count: number, changes: Partial<Team> = {}) => {
      const added = Array.from({ length: count }, (_, i) => ({
        ...store.teams[0]!,
        id: randomUUID(),
        captainUserId: randomUUID(),
        organizationName: `Org ${randomUUID()}`,
        teamName: `Group team ${i}`,
        status: 'APPROVED' as const,
        ...changes,
      }));
      store.teams.push(...added);
      return added.map((team) => team.id);
    };
    let calls = 0;
    const call = (method: 'GET' | 'POST' | 'DELETE', path = '', payload?: object) =>
      app.inject({
        method,
        url: `/api/v1/admin/draw/groups${path}`,
        headers: { authorization: adminAuth },
        payload,
        remoteAddress: `10.2.${calls >> 8}.${calls++ & 255}`, // no shared rate limit
      });
    const state = async () => (await call('GET')).json().data;

    beforeEach(() => {
      store.teams = store.teams.filter((team) => team.status !== 'APPROVED');
    });

    it('is only for admins, and the opponent draw no longer takes men', async () => {
      const [teamId] = addTeams(2);
      for (const authorization of [reviewerAuth, captainAuth]) {
        const res = await app.inject({
          method: 'POST',
          url: '/api/v1/admin/draw/groups',
          headers: { authorization },
          payload: { teamId },
        });
        expect(res.statusCode).toBe(403);
      }
      const old = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/draw',
        headers: { authorization: adminAuth },
        payload: { teamId },
      });
      expect(old.json().error.code).toBe('MENS_USE_GROUP_DRAW');
    });

    it('gives companies and universities a place each, and ignores women and drafts', async () => {
      const ids = [...addTeams(10), ...addTeams(12, { division: 'MENS_UNIVERSITY' })];
      addTeams(2, { division: 'WOMENS_INDUSTRY' });
      addTeams(2, { status: 'DRAFT' });
      expect((await state()).openPlaces).toHaveLength(22);

      for (const teamId of ids) {
        const allowed = (await state()).undrawnTeams.find(
          (team: { id: string }) => team.id === teamId,
        ).places;
        const res = await call('POST', '', { teamId });
        expect(res.statusCode).toBe(201);
        expect(allowed).toContain(res.json().data.place);
      }
      const done = await state();
      expect(done).toMatchObject({ undrawnTeams: [], openPlaces: [] });
      expect(new Set(done.drawn.map((entry: { place: string }) => entry.place)).size).toBe(22);

      const again = await call('POST', '', { teamId: ids[0] });
      expect(again.json().error.code).toBe('TEAM_ALREADY_DRAWN');
    });

    it('undoes one team, clears all, and frees the place of a withdrawn team', async () => {
      const ids = addTeams(16);
      const places: string[] = [];
      for (const teamId of ids) places.push((await call('POST', '', { teamId })).json().data.place);

      expect((await call('DELETE', `/${ids[3]}`)).statusCode).toBe(204);
      expect((await state()).openPlaces).toEqual([places[3]]);
      expect((await call('DELETE', `/${ids[3]}`)).statusCode).toBe(404);

      store.teams.find((team) => team.id === ids[5])!.status = 'WITHDRAWN';
      const [late] = addTeams(1);
      for (const teamId of [ids[3], late]) {
        expect((await call('POST', '', { teamId })).statusCode).toBe(201);
      }
      const { drawn } = await state();
      expect(drawn.map((entry: { place: string }) => entry.place).sort()).toEqual(places.sort());

      expect((await call('DELETE')).statusCode).toBe(204);
      expect(store.drawPlaces).toEqual([]);
      expect(store.auditLogs.filter((log) => log.action === 'DRAW_PLACE_CREATED')).toHaveLength(18);
      expect(store.auditLogs.filter((log) => log.action === 'DRAW_PLACE_DELETED')).toHaveLength(18);
    });

    it('rejects drafts, women, unknown teams, and a 33rd team', async () => {
      const [draft] = addTeams(1, { status: 'DRAFT' });
      const [women] = addTeams(1, { division: 'WOMENS_INDUSTRY' });
      for (const teamId of [draft, women]) {
        expect((await call('POST', '', { teamId })).json().error.code).toBe('TEAM_NOT_APPROVED');
      }
      expect((await call('POST', '', { teamId: randomUUID() })).statusCode).toBe(404);

      const ids = addTeams(33);
      for (const teamId of ids.slice(0, 32)) await call('POST', '', { teamId });
      expect((await call('POST', '', { teamId: ids[32] })).json().error.code).toBe('NO_PLACES_LEFT');
    });
  });

  describe('RBAC & Cache-Control', () => {
    it('returns 401 when unauthenticated and 403 for CAPTAIN and SCORER', async () => {
      const unauthRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/teams',
      });
      expect(unauthRes.statusCode).toBe(401);
      expect(unauthRes.headers['cache-control']).toBe('no-store');

      for (const authHeader of [captainAuth, scorerAuth]) {
        const listRes = await app.inject({
          method: 'GET',
          url: '/api/v1/admin/teams',
          headers: { authorization: authHeader },
        });
        expect(listRes.statusCode).toBe(403);
        expect(listRes.headers['cache-control']).toBe('no-store');
        expect(listRes.json().error.code).toBe('FORBIDDEN');

        const detailRes = await app.inject({
          method: 'GET',
          url: `/api/v1/admin/teams/${TEAM_PENDING_1_ID}`,
          headers: { authorization: authHeader },
        });
        expect(detailRes.statusCode).toBe(403);

        const reviewRes = await app.inject({
          method: 'POST',
          url: `/api/v1/admin/teams/${TEAM_PENDING_1_ID}/review`,
          headers: { authorization: authHeader },
          payload: { decision: 'APPROVE' },
        });
        expect(reviewRes.statusCode).toBe(403);
      }
    });

    it('allows both REVIEWER and ADMIN to access queue and team detail', async () => {
      for (const authHeader of [reviewerAuth, adminAuth]) {
        const listRes = await app.inject({
          method: 'GET',
          url: '/api/v1/admin/teams',
          headers: { authorization: authHeader },
        });
        expect(listRes.statusCode).toBe(200);
        expect(listRes.headers['cache-control']).toBe('no-store');

        const detailRes = await app.inject({
          method: 'GET',
          url: `/api/v1/admin/teams/${TEAM_PENDING_1_ID}`,
          headers: { authorization: authHeader },
        });
        expect(detailRes.statusCode).toBe(200);
      }
    });
  });

  describe('GET /api/v1/admin/teams & GET /api/v1/admin/teams/:teamId', () => {
    it('supports status/division/editionYear/search filtering, pagination, and includes playerCount and latestPaymentSlip', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/teams?status=PENDING_VERIFICATION&division=MENS_INDUSTRY&editionYear=2026&page=1&limit=2',
        headers: { authorization: reviewerAuth },
      });

      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.pagination).toEqual({
        page: 1,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
      expect(body.data).toHaveLength(2);
      expect(body.data[0]).toMatchObject({
        id: TEAM_PENDING_1_ID,
        teamName: 'WSO2 Strikers',
        playerCount: 6,
        latestPaymentSlip: {
          id: SLIP_1_NEW_ID,
          status: 'PENDING',
          referenceNumber: 'REF-NEW-002',
          paidAmountLkr: 25000,
        },
      });
      expect(typeof body.data[0].latestPaymentSlip.createdAt).toBe('string');

      const searchByOrg = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/teams?search=Sysco',
        headers: { authorization: reviewerAuth },
      });
      expect(searchByOrg.statusCode).toBe(200);
      expect(searchByOrg.json().data.map((t: { id: string }) => t.id)).toEqual([TEAM_PENDING_2_ID]);

      const searchByCode = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/teams?search=FS26-WI-001',
        headers: { authorization: reviewerAuth },
      });
      expect(searchByCode.statusCode).toBe(200);
      expect(searchByCode.json().data.map((t: { id: string }) => t.id)).toEqual([TEAM_APPROVED_ID]);
    });

    it('returns full team detail with players and paymentSlips ordered newest first, or 404 when missing', async () => {
      const detailRes = await app.inject({
        method: 'GET',
        url: `/api/v1/admin/teams/${TEAM_PENDING_1_ID}`,
        headers: { authorization: reviewerAuth },
      });
      expect(detailRes.statusCode).toBe(200);
      const detail = detailRes.json().data;
      expect(detail.players).toHaveLength(6);
      expect(detail.paymentSlips.map((s: { id: string }) => s.id)).toEqual([
        SLIP_1_NEW_ID,
        SLIP_1_OLD_ID,
      ]);

      const missingRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/teams/99999999-9999-4999-8999-999999999999',
        headers: { authorization: reviewerAuth },
      });
      expect(missingRes.statusCode).toBe(404);
    });
  });

  describe('POST /api/v1/admin/teams', () => {
    const input = {
      division: 'MENS_INDUSTRY',
      teamName: 'Late Entry',
      organizationName: 'Late Org',
      captainName: 'Late Captain',
      captainEmail: 'Nobody@Late.lk',
      captainPhone: '0771234567',
    };
    const add = (changes: object = {}, authorization = adminAuth) =>
      app.inject({
        method: 'POST',
        url: '/api/v1/admin/teams',
        headers: { authorization },
        payload: { ...input, ...changes },
      });

    it('adds an approved team after registration closed, without emailing anyone', async () => {
      store.eventConfigs[0]!.registrationCloseAt = new Date('2020-01-01');
      const res = await add();
      expect(res.statusCode).toBe(201);
      expect(res.json().data).toMatchObject({
        teamName: 'Late Entry',
        status: 'APPROVED',
        registrationCode: 'FS26-MI-001',
        captainUserId: ADMIN_ID,
        reviewedBy: ADMIN_ID,
        captainEmail: 'nobody@late.lk',
      });
      expect(store.auditLogs.map((log) => log.action)).toEqual(['TEAM_ADDED_BY_ADMIN']);
      expect(revalidationCalls).toEqual([['landing', 'stats']]);
      expect(sentApprovedEmails).toEqual([]);

      expect((await add({ teamName: 'late entry' })).json().error.code).toBe('DUPLICATE_TEAM_NAME');
    });

    it('gives the team to the captain only when that account is verified', async () => {
      const captain = store.users.find((user) => user.id === CAPTAIN_ID)!;
      captain.emailVerifiedAt = new Date();
      const linked = await add({ captainEmail: captain.email.toUpperCase() });
      expect(linked.json().data.captainUserId).toBe(CAPTAIN_ID);

      captain.emailVerifiedAt = null;
      const unlinked = await add({ teamName: 'Second', captainEmail: captain.email });
      expect(unlinked.json().data.captainUserId).toBe(ADMIN_ID);
      // maxTeams for this division is 2
      expect((await add({ teamName: 'Third' })).json().error.code).toBe('DIVISION_FULL');
    });

    it('is only for admins and checks the details', async () => {
      const before = store.teams.length;
      for (const auth of [reviewerAuth, captainAuth, scorerAuth]) {
        expect((await add({}, auth)).statusCode).toBe(403);
      }
      expect((await add({ captainPhone: 'x' })).statusCode).toBeGreaterThanOrEqual(400);
      expect(store.teams).toHaveLength(before);
    });
  });

  describe('POST /api/v1/admin/teams/:teamId/review', () => {
    it('approves team with advisory lock, sequential FS26-MI-001/002 codes, slip verification, dual audit logs, revalidation, and email', async () => {
      const approve1 = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/teams/${TEAM_PENDING_1_ID}/review`,
        headers: { authorization: reviewerAuth },
        payload: {
          decision: 'APPROVE',
          notes: 'Verified transfer receipt',
        },
      });

      expect(approve1.statusCode).toBe(200);
      expect(approve1.json().data).toMatchObject({
        id: TEAM_PENDING_1_ID,
        status: 'APPROVED',
        registrationCode: 'FS26-MI-001',
        reviewNotes: 'Verified transfer receipt',
        reviewedBy: REVIEWER_ID,
      });
      expect(approve1.json().data.paymentSlip).toMatchObject({
        id: SLIP_1_NEW_ID,
        status: 'VERIFIED',
      });
      expect(advisoryLockKeys).toEqual(['2026:MENS_INDUSTRY']);
      expect(store.auditLogs.map((log) => log.action)).toEqual([
        'TEAM_APPROVED',
        'SLIP_VERIFIED',
      ]);
      expect(revalidationCalls).toEqual([['landing', 'stats']]);
      expect(sentApprovedEmails).toEqual([
        {
          to: 'captain@wso2.com',
          teamName: 'WSO2 Strikers',
          registrationCode: 'FS26-MI-001',
        },
      ]);

      const approve2 = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/teams/${TEAM_PENDING_2_ID}/review`,
        headers: { authorization: adminAuth },
        payload: {
          decision: 'APPROVE',
        },
      });
      expect(approve2.statusCode).toBe(200);
      expect(approve2.json().data.registrationCode).toBe('FS26-MI-002');

      // Division maxTeams for MENS_INDUSTRY is 2 -> 3rd team fails with 409 DIVISION_FULL
      const approve3 = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/teams/${TEAM_PENDING_3_ID}/review`,
        headers: { authorization: adminAuth },
        payload: {
          decision: 'APPROVE',
        },
      });
      expect(approve3.statusCode).toBe(409);
      expect(approve3.json().error.code).toBe('DIVISION_FULL');
    });

    it('requires non-empty notes for REQUEST_CHANGES and REJECT, updates slip & team, writes audit log, and sends email', async () => {
      const missingNotesChanges = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/teams/${TEAM_PENDING_1_ID}/review`,
        headers: { authorization: reviewerAuth },
        payload: { decision: 'REQUEST_CHANGES', notes: '   ' },
      });
      expect(missingNotesChanges.statusCode).toBe(400);
      expect(missingNotesChanges.json().error.code).toBe('VALIDATION_ERROR');

      const missingNotesReject = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/teams/${TEAM_PENDING_1_ID}/review`,
        headers: { authorization: reviewerAuth },
        payload: { decision: 'REJECT' },
      });
      expect(missingNotesReject.statusCode).toBe(400);

      const changesRes = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/teams/${TEAM_PENDING_1_ID}/review`,
        headers: { authorization: reviewerAuth },
        payload: {
          decision: 'REQUEST_CHANGES',
          slipId: SLIP_1_NEW_ID,
          notes: 'Reference number is unreadable, please re-upload slip.',
        },
      });
      expect(changesRes.statusCode).toBe(200);
      expect(changesRes.json().data).toMatchObject({
        status: 'CHANGES_REQUESTED',
        reviewNotes: 'Reference number is unreadable, please re-upload slip.',
      });
      expect(changesRes.json().data.paymentSlip.status).toBe('REJECTED');
      expect(sentChangesEmails).toEqual([
        {
          to: 'captain@wso2.com',
          teamName: 'WSO2 Strikers',
          notes: 'Reference number is unreadable, please re-upload slip.',
        },
      ]);

      const rejectRes = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/teams/${TEAM_PENDING_2_ID}/review`,
        headers: { authorization: adminAuth },
        payload: {
          decision: 'REJECT',
          notes: 'Duplicate company entry beyond rules.',
        },
      });
      expect(rejectRes.statusCode).toBe(200);
      expect(rejectRes.json().data.status).toBe('REJECTED');
      expect(rejectRes.json().data.paymentSlip.status).toBe('REJECTED');
      expect(sentRejectedEmails).toEqual([
        {
          to: 'nimal@sysco.com',
          teamName: 'Sysco Titans',
          notes: 'Duplicate company entry beyond rules.',
        },
      ]);
      expect(store.auditLogs.map((l) => l.action)).toEqual([
        'TEAM_CHANGES_REQUESTED',
        'TEAM_REJECTED',
      ]);
    });

    it('supports WAITLIST decision and rejects invalid team state with 409 INVALID_TEAM_STATE', async () => {
      const waitlistRes = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/teams/${TEAM_PENDING_3_ID}/review`,
        headers: { authorization: reviewerAuth },
        payload: {
          decision: 'WAITLIST',
          notes: 'Division temporarily full',
        },
      });
      expect(waitlistRes.statusCode).toBe(200);
      expect(waitlistRes.json().data.status).toBe('WAITLISTED');
      expect(store.auditLogs.at(-1)?.action).toBe('TEAM_WAITLISTED');

      const alreadyApprovedRes = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/teams/${TEAM_APPROVED_ID}/review`,
        headers: { authorization: adminAuth },
        payload: { decision: 'REJECT', notes: 'Too late' },
      });
      expect(alreadyApprovedRes.statusCode).toBe(409);
      expect(alreadyApprovedRes.json().error.code).toBe('INVALID_TEAM_STATE');

      const draftRes = await app.inject({
        method: 'POST',
        url: `/api/v1/admin/teams/${TEAM_DRAFT_ID}/review`,
        headers: { authorization: adminAuth },
        payload: { decision: 'APPROVE' },
      });
      expect(draftRes.statusCode).toBe(409);
      expect(draftRes.json().error.code).toBe('INVALID_TEAM_STATE');
    });
  });

  describe('Live PARTICIPANTS & ORGANIZATIONS stats in GET /api/v1/public/landing', () => {
    it('computes PARTICIPANTS and ORGANIZATIONS from APPROVED teams in active editionYear while keeping MATCHES on manualValue', async () => {
      // Initial state: 1 APPROVED team (WSO2 Falcons, 6 players) -> 6 participants, 1 org
      const beforeRes = await app.inject({
        method: 'GET',
        url: '/api/v1/public/landing',
      });
      expect(beforeRes.statusCode).toBe(200);
      expect(beforeRes.json().data.stats).toEqual([
        expect.objectContaining({ key: 'participants', value: 6, mode: 'AUTO_COMPUTED' }),
        expect.objectContaining({ key: 'organizations', value: 1, mode: 'AUTO_COMPUTED' }),
        expect.objectContaining({ key: 'matches', value: 50, mode: 'AUTO_COMPUTED' }),
      ]);

      // Approve TEAM_PENDING_1_ID (WSO2, 6 players) -> 12 participants, still 1 distinct org (WSO2)
      await app.inject({
        method: 'POST',
        url: `/api/v1/admin/teams/${TEAM_PENDING_1_ID}/review`,
        headers: { authorization: reviewerAuth },
        payload: { decision: 'APPROVE' },
      });

      // Approve TEAM_PENDING_2_ID (Sysco LABS, 7 players) -> 19 participants, 2 distinct orgs
      await app.inject({
        method: 'POST',
        url: `/api/v1/admin/teams/${TEAM_PENDING_2_ID}/review`,
        headers: { authorization: reviewerAuth },
        payload: { decision: 'APPROVE' },
      });

      const afterRes = await app.inject({
        method: 'GET',
        url: '/api/v1/public/landing',
      });
      expect(afterRes.statusCode).toBe(200);
      expect(afterRes.json().data.stats).toEqual([
        expect.objectContaining({ key: 'participants', value: 19, mode: 'AUTO_COMPUTED' }),
        expect.objectContaining({ key: 'organizations', value: 2, mode: 'AUTO_COMPUTED' }),
        expect.objectContaining({ key: 'matches', value: 50, mode: 'AUTO_COMPUTED' }),
      ]);
    });
  });
});
