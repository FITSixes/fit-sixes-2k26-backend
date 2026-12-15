import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  announcements,
  auditLogs,
  eventConfigs,
  paymentSlips,
  players,
  teams,
  users,
  type Announcement,
  type AuditLog,
  type DivisionsConfig,
  type EventConfig,
  type PaymentSlip,
  type Player,
  type Team,
  type User,
} from '../../src/db/schema/index.js';
import type * as storageServiceModule from '../../src/services/storage.service.js';
import { createBearerAuthHeader } from '../helpers/auth.js';
import { splitPlanFee } from '../../src/config/registration-plans.js';

interface TeamsStore {
  announcements: Announcement[];
  users: User[];
  eventConfigs: EventConfig[];
  teams: Team[];
  players: Player[];
  paymentSlips: PaymentSlip[];
  auditLogs: AuditLog[];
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
  registration_group_id: 'registrationGroupId',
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
  pending_changes: 'pendingChanges',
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
  actor_user_id: 'actorUserId',
  action: 'action',
  entity_type: 'entityType',
  entity_id: 'entityId',
  before_state: 'beforeState',
  after_state: 'afterState',
  ip_address: 'ipAddress',
  target_audience: 'targetAudience',
  is_pinned: 'isPinned',
  published_at: 'publishedAt',
  expires_at: 'expiresAt',
  created_by: 'createdBy',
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

function splitTopLevelKeyword(sqlText: string, keyword: 'and' | 'or'): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  const lower = sqlText.toLowerCase();
  const token = ` ${keyword} `;

  for (let i = 0; i < sqlText.length; i++) {
    const ch = sqlText[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0 && lower.startsWith(token, i)) {
      parts.push(sqlText.slice(start, i));
      i += token.length - 1;
      start = i + 1;
    }
  }
  parts.push(sqlText.slice(start));
  return parts.map(stripOuterParens).filter(Boolean);
}

function toComparableValue(value: unknown): number | string | null {
  if (value instanceof Date) {
    return value.getTime();
  }
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) {
      const parsed = Date.parse(value);
      if (!Number.isNaN(parsed)) {
        return parsed;
      }
    }
    return value;
  }
  return null;
}

function matchesClause(
  row: Record<string, unknown>,
  clause: string,
  params: unknown[],
  isJoined: boolean,
): boolean {
  const orParts = splitTopLevelKeyword(clause, 'or');
  if (orParts.length > 1) {
    return orParts.some((part) => matchesClause(row, part, params, isJoined));
  }

  const andParts = splitTopLevelKeyword(clause, 'and');
  if (andParts.length > 1) {
    return andParts.every((part) => matchesClause(row, part, params, isJoined));
  }

  const isNotNullMatch = clause.match(/^(.+?)\s+is\s+not\s+null$/i);
  if (isNotNullMatch?.[1]) {
    const ref = resolveColRef(isNotNullMatch[1]);
    const val = readColumnValue(row, ref, isJoined);
    return val !== null && val !== undefined;
  }

  const isNullMatch = clause.match(/^(.+?)\s+is\s+null$/i);
  if (isNullMatch?.[1]) {
    const ref = resolveColRef(isNullMatch[1]);
    const val = readColumnValue(row, ref, isJoined);
    return val === null || val === undefined;
  }

  const notInMatch = clause.match(/^(.+?)\s+not\s+in\s*\((.+)\)$/i);
  if (notInMatch?.[1] && notInMatch[2]) {
    return !matchesClause(row, `${notInMatch[1]} in (${notInMatch[2]})`, params, isJoined);
  }

  const inMatch = clause.match(/^(.+?)\s+in\s*\((.+)\)$/i);
  if (inMatch?.[1] && inMatch[2]) {
    const ref = resolveColRef(inMatch[1]);
    const val = readColumnValue(row, ref, isJoined);
    const placeholders = [...inMatch[2].matchAll(/\$(\d+)/g)].map(
      (m) => params[Number(m[1]) - 1],
    );
    return placeholders.includes(val);
  }

  const neMatch = clause.match(/^(.+?)\s*(?:<>|!=)\s*\$(\d+)$/);
  if (neMatch?.[1] && neMatch[2]) {
    const ref = resolveColRef(neMatch[1]);
    const expected = params[Number(neMatch[2]) - 1];
    const val = readColumnValue(row, ref, isJoined);
    return val !== expected;
  }

  const lteMatch = clause.match(/^(.+?)\s*<=\s*\$(\d+)$/);
  if (lteMatch?.[1] && lteMatch[2]) {
    const ref = resolveColRef(lteMatch[1]);
    const expected = toComparableValue(params[Number(lteMatch[2]) - 1]);
    const val = toComparableValue(readColumnValue(row, ref, isJoined));
    return val !== null && expected !== null && val <= expected;
  }

  const gtMatch = clause.match(/^(.+?)\s*>\s*\$(\d+)$/);
  if (gtMatch?.[1] && gtMatch[2]) {
    const ref = resolveColRef(gtMatch[1]);
    const expected = toComparableValue(params[Number(gtMatch[2]) - 1]);
    const val = toComparableValue(readColumnValue(row, ref, isJoined));
    return val !== null && expected !== null && val > expected;
  }

  const eqMatch = clause.match(/^(.+?)\s*=\s*\$(\d+)$/);
  if (eqMatch?.[1] && eqMatch[2]) {
    const ref = resolveColRef(eqMatch[1]);
    const expected = params[Number(eqMatch[2]) - 1];
    const val = readColumnValue(row, ref, isJoined);
    return val === expected;
  }

  return true;
}

function resolveColRef(lhs: string): { table?: string; key: string; isLower: boolean } {
  const clean = lhs.trim();
  const lowerMatch = clean.match(/^lower\((.+)\)$/i);
  const inner = (lowerMatch?.[1] ?? clean).trim();
  const parts = inner.split('.').map((p) => p.replace(/"/g, '').trim());
  if (parts.length >= 2) {
    const rawCol = parts[parts.length - 1] ?? inner;
    return {
      table: parts[parts.length - 2],
      key: SNAKE_TO_CAMEL[rawCol] ?? rawCol,
      isLower: Boolean(lowerMatch),
    };
  }
  const rawCol = parts[0] ?? inner;
  return {
    key: SNAKE_TO_CAMEL[rawCol] ?? rawCol,
    isLower: Boolean(lowerMatch),
  };
}

function readColumnValue(
  rowOrJoined: Record<string, unknown>,
  ref: { table?: string; key: string; isLower: boolean },
  isJoined: boolean,
): unknown {
  let raw: unknown;
  if (isJoined && ref.table && ref.table in rowOrJoined) {
    const sub = rowOrJoined[ref.table] as Record<string, unknown> | undefined;
    raw = sub?.[ref.key];
  } else {
    raw = rowOrJoined[ref.key];
  }
  return ref.isLower && typeof raw === 'string' ? raw.toLowerCase() : raw;
}

function matchesWhere(
  row: Record<string, unknown>,
  whereSql?: SQL,
  isJoined = false,
): boolean {
  if (!whereSql) return true;
  const { sql: querySql, params } = dialect.sqlToQuery(whereSql);
  return matchesClause(row, stripOuterParens(querySql), params, isJoined);
}

function pickFields(
  rowOrJoined: Record<string, unknown>,
  selection?: Record<string, unknown>,
  isJoined = false,
): Record<string, unknown> {
  if (!selection) {
    return { ...rowOrJoined };
  }

  const out: Record<string, unknown> = {};
  for (const [alias, selVal] of Object.entries(selection)) {
    if (alias === 'count') {
      continue;
    }
    if (isJoined && selVal && typeof selVal === 'object' && 'table' in selVal && 'name' in selVal) {
      const colObj = selVal as { name: string; table?: { [key: symbol]: string } };
      const tableName =
        (colObj.table as Record<symbol, string> | undefined)?.[Symbol.for('drizzle:Name')] ??
        undefined;
      const key = SNAKE_TO_CAMEL[colObj.name] ?? colObj.name;
      if (tableName && tableName in rowOrJoined) {
        out[alias] = (rowOrJoined[tableName] as Record<string, unknown>)[key];
        continue;
      }
    }
    out[alias] = rowOrJoined[alias];
  }
  return out;
}

const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const REVIEWER_ID = '22222222-2222-4222-8222-222222222222';
const CAPTAIN_1_ID = '33333333-3333-4333-8333-333333333333';
const CAPTAIN_2_ID = '44444444-4444-4444-8444-444444444444';
const UNVERIFIED_CAPTAIN_ID = '55555555-5555-4555-8555-555555555555';
const SCORER_ID = '66666666-6666-4666-8666-666666666666';

function createDefaultDivisionsConfig(): DivisionsConfig {
  return {
    MENS_INDUSTRY: {
      enabled: true,
      label: "Men's Industry",
      feeAmountLkr: 25000,
      maxTeams: 32,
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
      enabled: false,
      label: "Women's University",
      feeAmountLkr: 8000,
      maxTeams: 16,
      minSquadSize: 6,
      maxSquadSize: 8,
      oversPerInnings: 5,
    },
  };
}

function createInitialStore(): TeamsStore {
  const now = new Date();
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
        isPartner: true,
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
        isPartner: true,
        role: 'REVIEWER',
        emailVerifiedAt: now,
        isActive: true,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: CAPTAIN_1_ID,
        email: 'captain1@acme.lk',
        passwordHash: 'hash',
        fullName: 'Captain One',
        phone: '+94771111111',
        organizationType: 'INDUSTRY',
        organizationName: 'Acme Tech',
        isPartner: true,
        role: 'CAPTAIN',
        emailVerifiedAt: now,
        isActive: true,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: CAPTAIN_2_ID,
        email: 'captain2@beta.lk',
        passwordHash: 'hash',
        fullName: 'Captain Two',
        phone: '+94772222222',
        organizationType: 'INDUSTRY',
        organizationName: 'Beta Corp',
        isPartner: true,
        role: 'CAPTAIN',
        emailVerifiedAt: now,
        isActive: true,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: UNVERIFIED_CAPTAIN_ID,
        email: 'unverified@gamma.lk',
        passwordHash: 'hash',
        fullName: 'Unverified Captain',
        phone: '+94773333333',
        organizationType: 'INDUSTRY',
        organizationName: 'Gamma Ltd',
        isPartner: true,
        role: 'CAPTAIN',
        emailVerifiedAt: null,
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
        phone: '+94774444444',
        organizationType: 'INTERNAL',
        organizationName: 'FIT Committee',
        isPartner: true,
        role: 'SCORER',
        emailVerifiedAt: now,
        isActive: true,
        lastLoginAt: now,
        createdAt: now,
        updatedAt: now,
      },
    ],
    eventConfigs: [
      {
        id: '99999999-9999-4999-8999-999999999991',
        editionYear: 2026,
        eventName: 'FIT Sixes 2K26',
        eventStartAt: null,
        timezone: 'Asia/Colombo',
        heroBadgeText: 'Registration Open',
        isPreviewMode: false,
        previewNoticeText: '',
        registrationOpenAt: new Date(now.getTime() - 24 * 60 * 60 * 1000),
        registrationCloseAt: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000),
        squadLockAt: null,
        partnerSectionLabel: 'Our 2026 partners',
        partnerDisplayYear: 2026,
        venueName: 'University of Moratuwa Grounds',
        venueMapUrl: null,
        contactEmail: 'info@fitsixes.lk',
        contactPhone: '+94770000000',
        divisionsConfig: createDefaultDivisionsConfig(),
        howToRegisterMd: '## Register',
        isActive: true,
        updatedBy: ADMIN_ID,
        updatedAt: now,
      },
    ],
    teams: [],
    players: [],
    paymentSlips: [],
    auditLogs: [],
    announcements: [],
  };
}

const mockStore: TeamsStore = createInitialStore();
const mockStagingBlobs = new Map<string, Buffer>();
const mockUploadedSlips = new Map<string, { body: Buffer; contentType: string }>();

const mockSendTeamSubmittedEmail = vi.fn(async () => ({
  delivered: true,
  provider: 'console' as const,
}));

function getTableRows(table: unknown): Record<string, unknown>[] {
  if (table === announcements) return mockStore.announcements as unknown as Record<string, unknown>[];
  if (table === users) return mockStore.users as unknown as Record<string, unknown>[];
  if (table === eventConfigs) return mockStore.eventConfigs as unknown as Record<string, unknown>[];
  if (table === teams) return mockStore.teams as unknown as Record<string, unknown>[];
  if (table === players) return mockStore.players as unknown as Record<string, unknown>[];
  if (table === paymentSlips) return mockStore.paymentSlips as unknown as Record<string, unknown>[];
  if (table === auditLogs) return mockStore.auditLogs as unknown as Record<string, unknown>[];
  throw new Error('Unsupported table in in-memory teams DB mock');
}

function getTableName(table: unknown): string {
  if (table === announcements) return 'announcements';
  if (table === teams) return 'teams';
  if (table === players) return 'players';
  if (table === paymentSlips) return 'payment_slips';
  if (table === eventConfigs) return 'event_configs';
  if (table === users) return 'users';
  if (table === auditLogs) return 'audit_logs';
  return 'unknown';
}

function createDbExecutor() {
  return {
    execute: async () => [{ '?column?': 1 }],
    select: (selection?: Record<string, unknown>) => ({
      from: (table: unknown) => {
        let whereClause: SQL | undefined;
        let maxRows: number | undefined;
        let joinedTable: unknown | undefined;

        const run = () => {
          const isCountQuery = Boolean(selection && 'count' in selection);
          if (joinedTable === teams && table === players) {
            const joinedRows = mockStore.players
              .map((p) => {
                const t = mockStore.teams.find((teamRow) => teamRow.id === p.teamId);
                return t ? { players: p, teams: t } : null;
              })
              .filter((r): r is { players: Player; teams: Team } => r !== null)
              .filter((r) => matchesWhere(r as unknown as Record<string, unknown>, whereClause, true));

            if (isCountQuery) {
              return [{ count: joinedRows.length }];
            }
            const sliced = maxRows !== undefined ? joinedRows.slice(0, maxRows) : joinedRows;
            return sliced.map((r) =>
              pickFields(r as unknown as Record<string, unknown>, selection, true),
            );
          }

          const rows = getTableRows(table).filter((r) => matchesWhere(r, whereClause));
          if (table === announcements) {
            rows.sort((a, b) => {
              const pinnedA = Boolean(a.isPinned);
              const pinnedB = Boolean(b.isPinned);
              if (pinnedA !== pinnedB) return pinnedA ? -1 : 1;
              const pubA = a.publishedAt instanceof Date ? a.publishedAt.getTime() : 0;
              const pubB = b.publishedAt instanceof Date ? b.publishedAt.getTime() : 0;
              if (pubA !== pubB) return pubB - pubA;
              const creA = a.createdAt instanceof Date ? a.createdAt.getTime() : 0;
              const creB = b.createdAt instanceof Date ? b.createdAt.getTime() : 0;
              return creB - creA;
            });
          }
          if (isCountQuery) {
            return [{ count: rows.length }];
          }
          const sliced = maxRows !== undefined ? rows.slice(0, maxRows) : rows;
          return sliced.map((r) => pickFields(r, selection));
        };

        const chain = {
          innerJoin: (targetTable: unknown, _on: SQL) => {
            joinedTable = targetTable;
            return chain;
          },
          where: (cond: SQL) => {
            whereClause = cond;
            return chain;
          },
          orderBy: () => chain,
          limit: (n: number) => {
            maxRows = n;
            return Promise.resolve(run());
          },
          then: <TResult1 = Record<string, unknown>[], TResult2 = never>(
            onfulfilled?:
              | ((value: Record<string, unknown>[]) => TResult1 | PromiseLike<TResult1>)
              | null,
            onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
          ) => Promise.resolve(run()).then(onfulfilled, onrejected),
        };

        return chain;
      },
    }),
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown> | Record<string, unknown>[]) => {
        const items = Array.isArray(values) ? values : [values];
        const now = new Date();
        const rows = getTableRows(table);
        const inserted: Record<string, unknown>[] = [];

        for (const item of items) {
          if (table === teams) {
            const editionYear = Number(item.editionYear ?? 2026);
            const division = String(item.division);
            const teamName = String(item.teamName);
            const duplicate = mockStore.teams.some(
              (t) =>
                t.editionYear === editionYear &&
                t.division === division &&
                t.status !== 'WITHDRAWN' &&
                t.teamName.toLowerCase() === teamName.toLowerCase(),
            );
            if (duplicate) {
              const err = new Error('duplicate key value violates unique constraint') as Error & {
                code: string;
              };
              err.code = '23505';
              throw err;
            }
          }

          const row: Record<string, unknown> = {
            id: randomUUID(),
            createdAt: now,
            ...(getTableName(table) === 'teams'
              ? {
                  editionYear: 2026,
                  registrationCode: null,
                  viceCaptainPhone: null,
                  status: 'DRAFT',
                  reviewNotes: null,
                  reviewedBy: null,
                  reviewedAt: null,
                  submittedAt: null,
                  pendingChanges: null,
                  updatedAt: now,
                }
              : {}),
            ...(getTableName(table) === 'players'
              ? {
                  isCaptain: false,
                  isSubstitute: false,
                  jerseyNumber: null,
                  tshirtSize: null,
                  updatedAt: now,
                }
              : {}),
            ...(getTableName(table) === 'payment_slips'
              ? {
                  status: 'PENDING',
                  reviewerNotes: null,
                  reviewedBy: null,
                  reviewedAt: null,
                }
              : {}),
            ...item,
          };
          rows.push(row);
          inserted.push(row);
        }

        return {
          returning: (selection?: Record<string, unknown>) =>
            Promise.resolve(inserted.map((r) => pickFields(r, selection))),
          then: <TResult1 = void, TResult2 = never>(
            onfulfilled?: ((value: void) => TResult1 | PromiseLike<TResult1>) | null,
            onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
          ) => Promise.resolve().then(onfulfilled, onrejected),
        };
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
              updated.push(row);
            }
          }

          return {
            returning: (selection?: Record<string, unknown>) =>
              Promise.resolve(updated.map((r) => pickFields(r, selection))),
            then: <TResult1 = void, TResult2 = never>(
              onfulfilled?: ((value: void) => TResult1 | PromiseLike<TResult1>) | null,
              onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
            ) => Promise.resolve().then(onfulfilled, onrejected),
          };
        },
      }),
    }),
    delete: (table: unknown) => ({
      where: (cond: SQL) => {
        const rows = getTableRows(table);
        const kept: Record<string, unknown>[] = [];
        const deleted: Record<string, unknown>[] = [];

        for (const row of rows) {
          if (matchesWhere(row, cond)) {
            deleted.push(row);
          } else {
            kept.push(row);
          }
        }

        rows.splice(0, rows.length, ...kept);

        return {
          returning: (selection?: Record<string, unknown>) =>
            Promise.resolve(deleted.map((r) => pickFields(r, selection))),
          then: <TResult1 = void, TResult2 = never>(
            onfulfilled?: ((value: void) => TResult1 | PromiseLike<TResult1>) | null,
            onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
          ) => Promise.resolve().then(onfulfilled, onrejected),
        };
      },
    }),
  };
}

vi.mock('../../src/db/index.js', () => {
  const db = createDbExecutor();

  async function withTransaction<T>(fn: (tx: ReturnType<typeof createDbExecutor>) => Promise<T>): Promise<T> {
    const snapshot: TeamsStore = {
      announcements: mockStore.announcements.map((r) => ({ ...r })),
      users: mockStore.users.map((r) => ({ ...r })),
      eventConfigs: mockStore.eventConfigs.map((r) => ({ ...r })),
      teams: mockStore.teams.map((r) => ({ ...r })),
      players: mockStore.players.map((r) => ({ ...r })),
      paymentSlips: mockStore.paymentSlips.map((r) => ({ ...r })),
      auditLogs: mockStore.auditLogs.map((r) => ({ ...r })),
    };

    try {
      return await fn(createDbExecutor());
    } catch (error) {
      mockStore.announcements = snapshot.announcements;
      mockStore.users = snapshot.users;
      mockStore.eventConfigs = snapshot.eventConfigs;
      mockStore.teams = snapshot.teams;
      mockStore.players = snapshot.players;
      mockStore.paymentSlips = snapshot.paymentSlips;
      mockStore.auditLogs = snapshot.auditLogs;
      throw error;
    }
  }

  return {
    db,
    withTransaction,
    pingDatabase: vi.fn(async () => undefined),
  };
});

vi.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: vi.fn(async (_client: unknown, command: { input?: { Key?: string } }) => {
    const key = command?.input?.Key ?? 'unknown';
    return `https://r2.example.com/signed/${key}?X-Amz-Expires=300`;
  }),
}));

vi.mock('../../src/services/storage.service.js', async () => {
  const actual = await vi.importActual<typeof storageServiceModule>(
    '../../src/services/storage.service.js',
  );

  return {
    ...actual,
    getR2Client: vi.fn(() => ({
      send: vi.fn(async (command: { input?: { Key?: string; Body?: Buffer; ContentType?: string } }) => {
        if (command?.input?.Key && command.input.Body) {
          mockUploadedSlips.set(command.input.Key, {
            body: command.input.Body,
            contentType: command.input.ContentType ?? 'application/octet-stream',
          });
        }
        return {};
      }),
    })),
    createStagingUploadUrl: vi.fn(async (input) => {
      return actual.createStagingUploadUrl({
        ...input,
        // Use actual validation logic; getR2Client inside actual is not our mocked export because
        // ESM module self-calls don't go through export bindings, so handle presign cleanly:
      }).catch(async (err) => {
        if (err && typeof err === 'object' && 'code' in err && err.code === 'STORAGE_NOT_CONFIGURED') {
          return {
            uploadUrl: `https://r2.example.com/presigned/${input.keyPrefix ?? 'staging'}/mock-key`,
            key: `${input.keyPrefix ?? 'staging'}/mock-staging-key.jpg`,
            bucket: input.bucket ?? 'fit-sixes-private',
            expiresIn: input.expiresIn ?? 300,
            contentType: input.contentType,
            maxBytes: input.maxBytes ?? 5 * 1024 * 1024,
          };
        }
        throw err;
      });
    }),
    getObjectBuffer: vi.fn(async (_bucket: string, key: string) => {
      const buf = mockStagingBlobs.get(key);
      if (!buf) {
        throw new Error(`Missing mock staging blob for key: ${key}`);
      }
      return buf;
    }),
    deleteObject: vi.fn(async (_bucket: string, key: string) => {
      mockStagingBlobs.delete(key);
    }),
    generatePrivateDownloadUrl: vi.fn(async (fileKey: string, expiresIn = 60) => {
      return `https://r2.example.com/private/${fileKey}?expiresIn=${expiresIn}`;
    }),
  };
});

vi.mock('../../src/services/email.service.js', () => ({
  sendTeamSubmittedEmail: mockSendTeamSubmittedEmail,
  sendVerificationEmail: vi.fn(async () => ({ delivered: true, provider: 'console' })),
  sendPasswordResetEmail: vi.fn(async () => ({ delivered: true, provider: 'console' })),
  sendTeamApprovedEmail: vi.fn(async () => ({ delivered: true, provider: 'console' })),
  sendTeamChangesRequestedEmail: vi.fn(async () => ({ delivered: true, provider: 'console' })),
  sendTeamRejectedEmail: vi.fn(async () => ({ delivered: true, provider: 'console' })),
}));

function buildValidPlayers(idPrefix = '19990000000') {
  return Array.from({ length: 6 }, (_, i) => ({
    fullName: `Player ${i + 1}`,
    role: 'BATTER' as const,
    isCaptain: i === 0,
    isSubstitute: false,
    identifierType: 'NIC' as const,
    identifierNumber: `${idPrefix}${i + 1}`,
    jerseyNumber: i + 1,
    tshirtSize: 'M' as const,
  }));
}

async function createSampleJpegBuffer(): Promise<Buffer> {
  return sharp({
    create: {
      width: 60,
      height: 40,
      channels: 3,
      background: { r: 20, g: 100, b: 200 },
    },
  })
    .jpeg({ quality: 90 })
    .withMetadata({
      exif: {
        IFD0: {
          Make: 'TestPhone',
        },
      },
    })
    .toBuffer();
}

const { buildApp } = await import('../../src/app.js');

describe('Teams & Payment Slips Integration (/api/v1/teams/*, /api/v1/payment-slips/*)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  }, 20_000);

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  beforeEach(() => {
    const fresh = createInitialStore();
    mockStore.announcements = fresh.announcements;
    mockStore.users = fresh.users;
    mockStore.eventConfigs = fresh.eventConfigs;
    mockStore.teams = fresh.teams;
    mockStore.players = fresh.players;
    mockStore.paymentSlips = fresh.paymentSlips;
    mockStore.auditLogs = fresh.auditLogs;
    mockStagingBlobs.clear();
    mockUploadedSlips.clear();
    mockSendTeamSubmittedEmail.mockClear();
  });

  it('enforces authentication, Cache-Control: no-store, registration window, division enabled, draft cap, and duplicate team name 409', async () => {
    const cap1Auth = await createBearerAuthHeader({ userId: CAPTAIN_1_ID, role: 'CAPTAIN' });
    const cap2Auth = await createBearerAuthHeader({ userId: CAPTAIN_2_ID, role: 'CAPTAIN' });
    const scorerAuth = await createBearerAuthHeader({ userId: SCORER_ID, role: 'SCORER' });

    const unauthRes = await app.inject({ method: 'GET', url: '/api/v1/teams/my' });
    expect(unauthRes.statusCode).toBe(401);
    expect(unauthRes.headers['cache-control']).toBe('no-store');

    const scorerCreate = await app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { authorization: scorerAuth.authorization },
      payload: {
        division: 'MENS_INDUSTRY',
        teamName: 'Scorer Team',
        organizationName: 'Org',
        captainName: 'Scorer',
        captainEmail: 'scorer@fitsixes.lk',
        captainPhone: '+94774444444',
      },
    });
    expect(scorerCreate.statusCode).toBe(403);

    // Disabled division -> 403 DIVISION_DISABLED
    const disabledRes = await app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { authorization: cap1Auth.authorization },
      payload: {
        division: 'WOMENS_UNIVERSITY',
        teamName: 'UoM Women',
        organizationName: 'UoM',
        captainName: 'Captain One',
        captainEmail: 'captain1@acme.lk',
        captainPhone: '+94771111111',
      },
    });
    expect(disabledRes.statusCode).toBe(403);
    expect(disabledRes.json().error.code).toBe('DIVISION_DISABLED');

    // Create team successfully and derive feeAmountLkr server-side
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { authorization: cap1Auth.authorization },
      payload: {
        division: 'MENS_INDUSTRY',
        teamName: 'Acme Strikers',
        organizationName: 'Acme Tech',
        captainName: 'Captain One',
        captainEmail: 'captain1@acme.lk',
        captainPhone: '+94771111111',
      },
    });
    expect(createRes.statusCode).toBe(201);
    expect(createRes.headers['cache-control']).toBe('no-store');
    const createdTeam = createRes.json().data;
    expect(createdTeam.status).toBe('DRAFT');
    expect(createdTeam.feeAmountLkr).toBe(25000);
    expect(createdTeam.editionYear).toBe(2026);

    // Case-insensitive duplicate teamName in same (editionYear, division) -> 409
    const dupRes = await app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { authorization: cap2Auth.authorization },
      payload: {
        division: 'MENS_INDUSTRY',
        teamName: 'acme strikers',
        organizationName: 'Beta Corp',
        captainName: 'Captain Two',
        captainEmail: 'captain2@beta.lk',
        captainPhone: '+94772222222',
      },
    });
    expect(dupRes.statusCode).toBe(409);
    expect(dupRes.json().error.code).toBe('DUPLICATE_TEAM_NAME');
    expect(dupRes.json().error.details[0]).toMatchObject({
      field: 'teamName',
      issue: 'DUPLICATE_TEAM_NAME',
    });

    // Enforce MAX_DRAFTS_PER_USER = 5
    for (let i = 2; i <= 5; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/teams',
        headers: { authorization: cap1Auth.authorization },
        payload: {
          division: 'MENS_INDUSTRY',
          teamName: `Acme Draft ${i}`,
          organizationName: 'Acme Tech',
          captainName: 'Captain One',
          captainEmail: 'captain1@acme.lk',
          captainPhone: '+94771111111',
        },
      });
      expect(res.statusCode).toBe(201);
    }

    const sixthDraft = await app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { authorization: cap1Auth.authorization },
      payload: {
        division: 'MENS_INDUSTRY',
        teamName: 'Acme Draft 6',
        organizationName: 'Acme Tech',
        captainName: 'Captain One',
        captainEmail: 'captain1@acme.lk',
        captainPhone: '+94771111111',
      },
    });
    expect(sixthDraft.statusCode).toBe(409);
    expect(sixthDraft.json().error.code).toBe('MAX_DRAFTS_REACHED');

    // Closed registration window -> 403 REGISTRATION_CLOSED
    mockStore.eventConfigs[0]!.registrationCloseAt = new Date(Date.now() - 1000);
    const closedRes = await app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { authorization: cap2Auth.authorization },
      payload: {
        division: 'MENS_INDUSTRY',
        teamName: 'Late Team',
        organizationName: 'Beta Corp',
        captainName: 'Captain Two',
        captainEmail: 'captain2@beta.lk',
        captainPhone: '+94772222222',
      },
    });
    expect(closedRes.statusCode).toBe(403);
    expect(closedRes.json().error.code).toBe('REGISTRATION_CLOSED');
  });

  it('enforces team read/update access, cross-team duplicate player ID 409, and squadLockAt on APPROVED teams', async () => {
    const cap1Auth = await createBearerAuthHeader({ userId: CAPTAIN_1_ID, role: 'CAPTAIN' });
    const cap2Auth = await createBearerAuthHeader({ userId: CAPTAIN_2_ID, role: 'CAPTAIN' });
    const reviewerAuth = await createBearerAuthHeader({ userId: REVIEWER_ID, role: 'REVIEWER' });
    const adminAuth = await createBearerAuthHeader({ userId: ADMIN_ID, role: 'ADMIN' });

    const t1Res = await app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { authorization: cap1Auth.authorization },
      payload: {
        division: 'MENS_INDUSTRY',
        teamName: 'Alpha Sixers',
        organizationName: 'Acme Tech',
        captainName: 'Captain One',
        captainEmail: 'captain1@acme.lk',
        captainPhone: '+94771111111',
      },
    });
    const team1Id = t1Res.json().data.id as string;

    // Access control on GET /teams/:teamId
    const cap2Read = await app.inject({
      method: 'GET',
      url: `/api/v1/teams/${team1Id}`,
      headers: { authorization: cap2Auth.authorization },
    });
    expect(cap2Read.statusCode).toBe(403);

    const reviewerRead = await app.inject({
      method: 'GET',
      url: `/api/v1/teams/${team1Id}`,
      headers: { authorization: reviewerAuth.authorization },
    });
    expect(reviewerRead.statusCode).toBe(200);

    // Owner updates metadata in DRAFT
    const patchRes = await app.inject({
      method: 'PATCH',
      url: `/api/v1/teams/${team1Id}`,
      headers: { authorization: cap1Auth.authorization },
      payload: { teamName: 'Alpha Strikers' },
    });
    expect(patchRes.statusCode).toBe(200);
    expect(patchRes.json().data.teamName).toBe('Alpha Strikers');

    // Replace squad with lowercase identifier -> normalized uppercase
    const squadPlayers = buildValidPlayers('1998abc000');
    const putSquad1 = await app.inject({
      method: 'PUT',
      url: `/api/v1/teams/${team1Id}/players`,
      headers: { authorization: cap1Auth.authorization },
      payload: { players: squadPlayers },
    });
    expect(putSquad1.statusCode).toBe(200);
    expect(putSquad1.json().data.players[0].identifierNumber).toBe('1998ABC0001');

    // Mark team1 APPROVED so its player IDs block same-division registration
    mockStore.teams.find((t) => t.id === team1Id)!.status = 'APPROVED';

    // Create team2 in same division and attempt to reuse player 1's identifier -> 409
    const t2Res = await app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { authorization: cap2Auth.authorization },
      payload: {
        division: 'MENS_INDUSTRY',
        teamName: 'Beta Sixers',
        organizationName: 'Beta Corp',
        captainName: 'Captain Two',
        captainEmail: 'captain2@beta.lk',
        captainPhone: '+94772222222',
      },
    });
    const team2Id = t2Res.json().data.id as string;

    const conflictingSquad = buildValidPlayers('2001000000');
    conflictingSquad[2]!.identifierNumber = '1998abc0001';

    const dupPlayerRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/teams/${team2Id}/players`,
      headers: { authorization: cap2Auth.authorization },
      payload: { players: conflictingSquad },
    });
    expect(dupPlayerRes.statusCode).toBe(409);
    expect(dupPlayerRes.json().error.code).toBe('DUPLICATE_PLAYER_ID');
    expect(dupPlayerRes.json().error.details[0]).toMatchObject({
      field: 'players.2.identifierNumber',
      issue: 'DUPLICATE_PLAYER_ID',
    });

    // Same player ID IS allowed in a different division (MENS_UNIVERSITY)
    mockStore.users.find((user) => user.id === CAPTAIN_2_ID)!.organizationType = 'UNIVERSITY';
    const t3Res = await app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { authorization: cap2Auth.authorization },
      payload: {
        division: 'MENS_UNIVERSITY',
        teamName: 'UoM Sixers',
        organizationName: 'University of Moratuwa',
        captainName: 'Captain Two',
        captainEmail: 'captain2@beta.lk',
        captainPhone: '+94772222222',
      },
    });
    const team3Id = t3Res.json().data.id as string;

    const diffDivSquadRes = await app.inject({
      method: 'PUT',
      url: `/api/v1/teams/${team3Id}/players`,
      headers: { authorization: cap2Auth.authorization },
      payload: { players: conflictingSquad },
    });
    expect(diffDivSquadRes.statusCode).toBe(200);

    // Owner's metadata edit on an APPROVED team waits for an admin
    const pendingPatch = await app.inject({
      method: 'PATCH',
      url: `/api/v1/teams/${team1Id}`,
      headers: { authorization: cap1Auth.authorization },
      payload: { teamName: 'Waiting Name' },
    });
    expect(pendingPatch.statusCode).toBe(200);
    expect(pendingPatch.json().data.teamName).not.toBe('Waiting Name');
    expect(pendingPatch.json().data.pendingChanges.details).toEqual({ teamName: 'Waiting Name' });

    // Owner CAN request a new squad on APPROVED team before squadLockAt
    mockStore.eventConfigs[0]!.squadLockAt = new Date(Date.now() + 3600_000);
    const unlockedSquad = await app.inject({
      method: 'PUT',
      url: `/api/v1/teams/${team1Id}/players`,
      headers: { authorization: cap1Auth.authorization },
      payload: { players: buildValidPlayers('1998XYZ000') },
    });
    expect(unlockedSquad.statusCode).toBe(200);

    // Owner is BLOCKED from editing squad after squadLockAt; ADMIN can override
    mockStore.eventConfigs[0]!.squadLockAt = new Date(Date.now() - 1000);
    const lockedSquad = await app.inject({
      method: 'PUT',
      url: `/api/v1/teams/${team1Id}/players`,
      headers: { authorization: cap1Auth.authorization },
      payload: { players: buildValidPlayers('1998ZZZ000') },
    });
    expect(lockedSquad.statusCode).toBe(403);
    expect(lockedSquad.json().error.code).toBe('SQUAD_LOCKED');

    const adminOverride = await app.inject({
      method: 'PUT',
      url: `/api/v1/teams/${team1Id}/players`,
      headers: { authorization: adminAuth.authorization },
      payload: { players: buildValidPlayers('1998ADM000') },
    });
    expect(adminOverride.statusCode).toBe(200);
  });

  it('handles payment slip presign, magic-byte validation + EXIF stripping, signed download URL, and unverified/capacity submit rules', async () => {
    const cap1Auth = await createBearerAuthHeader({ userId: CAPTAIN_1_ID, role: 'CAPTAIN' });
    const cap2Auth = await createBearerAuthHeader({ userId: CAPTAIN_2_ID, role: 'CAPTAIN' });
    const unverifiedAuth = await createBearerAuthHeader({
      userId: UNVERIFIED_CAPTAIN_ID,
      role: 'CAPTAIN',
      emailVerified: false,
    });
    const reviewerAuth = await createBearerAuthHeader({ userId: REVIEWER_ID, role: 'REVIEWER' });
    const scorerAuth = await createBearerAuthHeader({ userId: SCORER_ID, role: 'SCORER' });

    // Create team for unverified captain -> submit must fail with 403 EMAIL_NOT_VERIFIED
    const unverifiedTeamRes = await app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { authorization: unverifiedAuth.authorization },
      payload: {
        division: 'MENS_INDUSTRY',
        teamName: 'Unverified XI',
        organizationName: 'Gamma Ltd',
        captainName: 'Unverified Captain',
        captainEmail: 'unverified@gamma.lk',
        captainPhone: '+94773333333',
      },
    });
    const unverifiedTeamId = unverifiedTeamRes.json().data.id as string;

    const unverifiedSubmit = await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${unverifiedTeamId}/submit`,
      headers: { authorization: unverifiedAuth.authorization },
    });
    expect(unverifiedSubmit.statusCode).toBe(403);
    expect(unverifiedSubmit.json().error.code).toBe('EMAIL_NOT_VERIFIED');

    // Verified captain creates team
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { authorization: cap1Auth.authorization },
      payload: {
        division: 'WOMENS_INDUSTRY',
        teamName: 'Acme Queens',
        organizationName: 'Acme Tech',
        captainName: 'Captain One',
        captainEmail: 'captain1@acme.lk',
        captainPhone: '+94771111111',
      },
    });
    const teamId = createRes.json().data.id as string;

    // Presign > 5 MB rejected with 413
    const oversizePresign = await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${teamId}/payment-slips/presign`,
      headers: { authorization: cap1Auth.authorization },
      payload: {
        contentType: 'application/pdf',
        contentLength: 5 * 1024 * 1024 + 1,
      },
    });
    expect(oversizePresign.statusCode).toBe(413);
    expect(oversizePresign.json().error.code).toBe('PAYLOAD_TOO_LARGE');

    // Valid presign
    const presignRes = await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${teamId}/payment-slips/presign`,
      headers: { authorization: cap1Auth.authorization },
      payload: {
        contentType: 'image/jpeg',
        contentLength: 10240,
      },
    });
    expect(presignRes.statusCode).toBe(200);
    const { stagingKey, expiresIn, uploadUrl } = presignRes.json().data;
    expect(uploadUrl).toContain('https://');
    expect(stagingKey).toContain('staging/slips/');
    expect(expiresIn).toBe(300);

    // Spoofed executable in staging -> 400 UNSUPPORTED_MEDIA_TYPE
    const spoofKey = 'staging/slips/spoofed-slip.jpg';
    mockStagingBlobs.set(
      spoofKey,
      Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]),
    );
    const spoofAttach = await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${teamId}/payment-slips`,
      headers: { authorization: cap1Auth.authorization },
      payload: {
        stagingKey: spoofKey,
        bankName: 'Commercial Bank',
        paymentMethod: 'BANK_TRANSFER',
        referenceNumber: 'COMB-SPOOF-1',
        paidAmountLkr: 20000,
        paidAt: '2026-11-05T10:00:00Z',
      },
    });
    expect(spoofAttach.statusCode).toBe(400);
    expect(spoofAttach.json().error.details[0].issue).toBe('UNSUPPORTED_MEDIA_TYPE');

    // Valid JPEG with EXIF in staging -> EXIF stripped, saved to private R2, staging deleted
    const jpegWithExif = await createSampleJpegBuffer();
    mockStagingBlobs.set(stagingKey, jpegWithExif);

    const attachRes = await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${teamId}/payment-slips`,
      headers: { authorization: cap1Auth.authorization },
      payload: {
        stagingKey,
        bankName: 'Commercial Bank',
        paymentMethod: 'BANK_TRANSFER',
        referenceNumber: 'COMB-2026-8888',
        paidAmountLkr: 20000,
        paidAt: '2026-11-05T10:00:00Z',
      },
    });
    expect(attachRes.statusCode).toBe(201);
    const slip = attachRes.json().data;
    expect(slip.status).toBe('PENDING');
    expect(slip.fileMimeType).toBe('image/jpeg');
    expect(slip.fileKey).toBeUndefined();
    expect(mockStagingBlobs.has(stagingKey)).toBe(false);
    expect(mockUploadedSlips.size).toBe(1);
    const storedSlipEntry = [...mockUploadedSlips.values()][0]!;
    const cleanedMeta = await sharp(storedSlipEntry.body).metadata();
    expect(cleanedMeta.exif).toBeUndefined();

    // Signed download URL permissions: owner + REVIEWER allowed, other CAPTAIN + SCORER forbidden
    const ownerDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/payment-slips/${slip.id}/download-url`,
      headers: { authorization: cap1Auth.authorization },
    });
    expect(ownerDownload.statusCode).toBe(200);
    expect(ownerDownload.headers['cache-control']).toBe('no-store');
    expect(ownerDownload.json().data.expiresIn).toBe(60);

    const reviewerDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/payment-slips/${slip.id}/download-url`,
      headers: { authorization: reviewerAuth.authorization },
    });
    expect(reviewerDownload.statusCode).toBe(200);

    const cap2Download = await app.inject({
      method: 'GET',
      url: `/api/v1/payment-slips/${slip.id}/download-url`,
      headers: { authorization: cap2Auth.authorization },
    });
    expect(cap2Download.statusCode).toBe(403);

    const scorerDownload = await app.inject({
      method: 'GET',
      url: `/api/v1/payment-slips/${slip.id}/download-url`,
      headers: { authorization: scorerAuth.authorization },
    });
    expect(scorerDownload.statusCode).toBe(403);

    // Add valid squad and submit -> PENDING_VERIFICATION + audit log + email
    await app.inject({
      method: 'PUT',
      url: `/api/v1/teams/${teamId}/players`,
      headers: { authorization: cap1Auth.authorization },
      payload: { players: buildValidPlayers('1997QUEENS') },
    });

    const submitRes = await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${teamId}/submit`,
      headers: { authorization: cap1Auth.authorization },
    });
    expect(submitRes.statusCode).toBe(200);
    expect(submitRes.json().data.status).toBe('PENDING_VERIFICATION');
    expect(submitRes.json().data.submittedAt).toBeTruthy();
    expect(mockStore.auditLogs.some((a) => a.action === 'TEAM_SUBMITTED' && a.entityId === teamId)).toBe(true);
    expect(mockSendTeamSubmittedEmail).toHaveBeenCalledTimes(1);

    // GET /api/v1/teams/my returns teams with players & sanitized slips
    const myTeamsRes = await app.inject({
      method: 'GET',
      url: '/api/v1/teams/my',
      headers: { authorization: cap1Auth.authorization },
    });
    expect(myTeamsRes.statusCode).toBe(200);
    expect(myTeamsRes.json().data).toHaveLength(1);
    expect(myTeamsRes.json().data[0].players).toHaveLength(6);
    expect(myTeamsRes.json().data[0].paymentSlips).toHaveLength(1);
    expect(myTeamsRes.json().data[0].paymentSlips[0].fileKey).toBeUndefined();

    // Division full capacity check: set WOMENS_INDUSTRY maxTeams = 1, cap2 creates & tries to submit
    mockStore.eventConfigs[0]!.divisionsConfig.WOMENS_INDUSTRY!.maxTeams = 1;
    const cap2TeamRes = await app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { authorization: cap2Auth.authorization },
      payload: {
        division: 'WOMENS_INDUSTRY',
        teamName: 'Beta Queens',
        organizationName: 'Beta Corp',
        captainName: 'Captain Two',
        captainEmail: 'captain2@beta.lk',
        captainPhone: '+94772222222',
      },
    });
    const cap2TeamId = cap2TeamRes.json().data.id as string;

    await app.inject({
      method: 'PUT',
      url: `/api/v1/teams/${cap2TeamId}/players`,
      headers: { authorization: cap2Auth.authorization },
      payload: { players: buildValidPlayers('1996BETAQ') },
    });

    const cap2Pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'utf8');
    mockStagingBlobs.set('staging/slips/cap2-slip.pdf', cap2Pdf);
    await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${cap2TeamId}/payment-slips`,
      headers: { authorization: cap2Auth.authorization },
      payload: {
        stagingKey: 'staging/slips/cap2-slip.pdf',
        bankName: 'Sampath Bank',
        paymentMethod: 'ONLINE_TRANSFER',
        referenceNumber: 'SAMP-2026-01',
        paidAmountLkr: 20000,
        paidAt: '2026-11-05T11:00:00Z',
      },
    });

    const divisionFullRes = await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${cap2TeamId}/submit`,
      headers: { authorization: cap2Auth.authorization },
    });
    expect(divisionFullRes.statusCode).toBe(409);
    expect(divisionFullRes.json().error.code).toBe('DIVISION_FULL');

    // With allowWaitlist = true -> transitions to WAITLISTED
    mockStore.eventConfigs[0]!.divisionsConfig.WOMENS_INDUSTRY!.allowWaitlist = true;
    const waitlistedRes = await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${cap2TeamId}/submit`,
      headers: { authorization: cap2Auth.authorization },
    });
    expect(waitlistedRes.statusCode).toBe(200);
    expect(waitlistedRes.json().data.status).toBe('WAITLISTED');
  });

  it('enforces PAYMENT_SLIP_UPLOAD rate limit (10 / 1hr per userId -> 429)', async () => {
    const cap2Auth = await createBearerAuthHeader({ userId: CAPTAIN_2_ID, role: 'CAPTAIN' });
    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { authorization: cap2Auth.authorization },
      payload: {
        division: 'MENS_INDUSTRY',
        teamName: 'Rate Limit XI',
        organizationName: 'Beta Corp',
        captainName: 'Captain Two',
        captainEmail: 'captain2@beta.lk',
        captainPhone: '+94772222222',
      },
    });
    const teamId = createRes.json().data.id as string;

    for (let i = 0; i < 10; i++) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/v1/teams/${teamId}/payment-slips/presign`,
        headers: { authorization: cap2Auth.authorization },
        payload: {
          contentType: 'image/png',
          contentLength: 4096,
        },
      });
      expect(res.statusCode).toBe(200);
    }

    const eleventhRes = await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${teamId}/payment-slips/presign`,
      headers: { authorization: cap2Auth.authorization },
      payload: {
        contentType: 'image/png',
        contentLength: 4096,
      },
    });
    expect(eleventhRes.statusCode).toBe(429);
    expect(eleventhRes.json().error.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('returns active CAPTAINS and ALL announcements on GET /api/v1/teams/announcements ordered by pin and recency', async () => {
    const cap1Auth = await createBearerAuthHeader({ userId: CAPTAIN_1_ID, role: 'CAPTAIN' });
    const adminAuth = await createBearerAuthHeader({ userId: ADMIN_ID, role: 'ADMIN' });
    const scorerAuth = await createBearerAuthHeader({ userId: SCORER_ID, role: 'SCORER' });
    const reviewerAuth = await createBearerAuthHeader({ userId: REVIEWER_ID, role: 'REVIEWER' });

    const now = Date.now();
    mockStore.announcements.push(
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        title: 'Captain Briefing',
        body: 'Report 30 minutes early',
        severity: 'URGENT',
        targetAudience: 'CAPTAINS',
        isPinned: false,
        publishedAt: new Date(now - 1000 * 60),
        expiresAt: new Date(now + 1000 * 3600),
        createdBy: ADMIN_ID,
        createdAt: new Date(now - 1000 * 60),
      },
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
        title: 'All Participants Notice',
        body: 'Water stations at pavilion',
        severity: 'INFO',
        targetAudience: 'ALL',
        isPinned: true,
        publishedAt: new Date(now - 1000 * 120),
        expiresAt: null,
        createdBy: ADMIN_ID,
        createdAt: new Date(now - 1000 * 120),
      },
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3',
        title: 'Public Only Notice',
        body: 'Spectator entry details',
        severity: 'INFO',
        targetAudience: 'PUBLIC',
        isPinned: true,
        publishedAt: new Date(now - 1000 * 30),
        expiresAt: null,
        createdBy: ADMIN_ID,
        createdAt: new Date(now - 1000 * 30),
      },
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa4',
        title: 'Expired Captain Notice',
        body: 'Old deadline',
        severity: 'WARNING',
        targetAudience: 'CAPTAINS',
        isPinned: true,
        publishedAt: new Date(now - 1000 * 7200),
        expiresAt: new Date(now - 1000 * 60),
        createdBy: ADMIN_ID,
        createdAt: new Date(now - 1000 * 7200),
      },
      {
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa5',
        title: 'Unpublished Draft Notice',
        body: 'Not ready yet',
        severity: 'INFO',
        targetAudience: 'CAPTAINS',
        isPinned: false,
        publishedAt: null,
        expiresAt: null,
        createdBy: ADMIN_ID,
        createdAt: new Date(now - 1000 * 10),
      },
    );

    const unauthRes = await app.inject({ method: 'GET', url: '/api/v1/teams/announcements' });
    expect(unauthRes.statusCode).toBe(401);

    const scorerRes = await app.inject({
      method: 'GET',
      url: '/api/v1/teams/announcements',
      headers: { authorization: scorerAuth.authorization },
    });
    expect(scorerRes.statusCode).toBe(403);

    const reviewerRes = await app.inject({
      method: 'GET',
      url: '/api/v1/teams/announcements',
      headers: { authorization: reviewerAuth.authorization },
    });
    expect(reviewerRes.statusCode).toBe(403);

    const capRes = await app.inject({
      method: 'GET',
      url: '/api/v1/teams/announcements',
      headers: { authorization: cap1Auth.authorization },
    });
    expect(capRes.statusCode).toBe(200);
    expect(capRes.headers['cache-control']).toBe('no-store');
    expect(capRes.json().data.map((a: { id: string }) => a.id)).toEqual([
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2',
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
    ]);
    expect(capRes.json().data[0].createdBy).toBeUndefined();

    const adminRes = await app.inject({
      method: 'GET',
      url: '/api/v1/teams/announcements',
      headers: { authorization: adminAuth.authorization },
    });
    expect(adminRes.statusCode).toBe(200);
    expect(adminRes.json().data).toHaveLength(2);
  });

  it('supports POST /api/v1/teams/:teamId/withdraw for valid states, enforces 403 non-owner and 409 INVALID_TEAM_STATE, and writes TEAM_WITHDRAWN audit log', async () => {
    const cap1Auth = await createBearerAuthHeader({ userId: CAPTAIN_1_ID, role: 'CAPTAIN' });
    const cap2Auth = await createBearerAuthHeader({ userId: CAPTAIN_2_ID, role: 'CAPTAIN' });
    const adminAuth = await createBearerAuthHeader({ userId: ADMIN_ID, role: 'ADMIN' });

    const createRes = await app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { authorization: cap1Auth.authorization },
      payload: {
        division: 'MENS_INDUSTRY',
        teamName: 'Withdraw XI',
        organizationName: 'Acme Tech',
        captainName: 'Captain One',
        captainEmail: 'captain1@acme.lk',
        captainPhone: '+94771111111',
      },
    });
    const teamId = createRes.json().data.id as string;

    // Non-owner captain -> 403 FORBIDDEN
    const nonOwnerRes = await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${teamId}/withdraw`,
      headers: { authorization: cap2Auth.authorization },
    });
    expect(nonOwnerRes.statusCode).toBe(403);
    expect(nonOwnerRes.json().error.code).toBe('FORBIDDEN');

    // Non-existent team -> 404 TEAM_NOT_FOUND
    const missingRes = await app.inject({
      method: 'POST',
      url: '/api/v1/teams/00000000-0000-4000-8000-000000000000/withdraw',
      headers: { authorization: cap1Auth.authorization },
    });
    expect(missingRes.statusCode).toBe(404);
    expect(missingRes.json().error.code).toBe('TEAM_NOT_FOUND');

    // Owner cannot withdraw APPROVED or REJECTED team -> 409 INVALID_TEAM_STATE
    mockStore.teams.find((t) => t.id === teamId)!.status = 'APPROVED';
    const approvedOwnerRes = await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${teamId}/withdraw`,
      headers: { authorization: cap1Auth.authorization },
    });
    expect(approvedOwnerRes.statusCode).toBe(409);
    expect(approvedOwnerRes.json().error.code).toBe('INVALID_TEAM_STATE');

    mockStore.teams.find((t) => t.id === teamId)!.status = 'REJECTED';
    const rejectedOwnerRes = await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${teamId}/withdraw`,
      headers: { authorization: cap1Auth.authorization },
    });
    expect(rejectedOwnerRes.statusCode).toBe(409);
    expect(rejectedOwnerRes.json().error.code).toBe('INVALID_TEAM_STATE');

    // Owner CAN withdraw from PENDING_VERIFICATION, WAITLISTED, CHANGES_REQUESTED, DRAFT
    mockStore.teams.find((t) => t.id === teamId)!.status = 'PENDING_VERIFICATION';
    const withdrawRes = await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${teamId}/withdraw`,
      headers: { authorization: cap1Auth.authorization },
    });
    expect(withdrawRes.statusCode).toBe(200);
    expect(withdrawRes.headers['cache-control']).toBe('no-store');
    expect(withdrawRes.json().data.status).toBe('WITHDRAWN');

    const withdrawAudit = mockStore.auditLogs.find(
      (a) => a.action === 'TEAM_WITHDRAWN' && a.entityId === teamId,
    );
    expect(withdrawAudit).toBeDefined();
    expect(withdrawAudit?.beforeState).toEqual({ status: 'PENDING_VERIFICATION' });
    expect(withdrawAudit?.afterState).toEqual({ status: 'WITHDRAWN' });

    // Already WITHDRAWN -> 409 INVALID_TEAM_STATE (even for ADMIN)
    const doubleWithdrawOwner = await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${teamId}/withdraw`,
      headers: { authorization: cap1Auth.authorization },
    });
    expect(doubleWithdrawOwner.statusCode).toBe(409);
    expect(doubleWithdrawOwner.json().error.code).toBe('INVALID_TEAM_STATE');

    const doubleWithdrawAdmin = await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${teamId}/withdraw`,
      headers: { authorization: adminAuth.authorization },
    });
    expect(doubleWithdrawAdmin.statusCode).toBe(409);
    expect(doubleWithdrawAdmin.json().error.code).toBe('INVALID_TEAM_STATE');

    // Withdrawn team frees its name in the same (editionYear, division)
    const reuseNameRes = await app.inject({
      method: 'POST',
      url: '/api/v1/teams',
      headers: { authorization: cap2Auth.authorization },
      payload: {
        division: 'MENS_INDUSTRY',
        teamName: 'Withdraw XI',
        organizationName: 'Beta Corp',
        captainName: 'Captain Two',
        captainEmail: 'captain2@beta.lk',
        captainPhone: '+94772222222',
      },
    });
    expect(reuseNameRes.statusCode).toBe(201);
    const secondTeamId = reuseNameRes.json().data.id as string;

    // ADMIN CAN withdraw an APPROVED team
    mockStore.teams.find((t) => t.id === secondTeamId)!.status = 'APPROVED';
    const adminWithdrawApproved = await app.inject({
      method: 'POST',
      url: `/api/v1/teams/${secondTeamId}/withdraw`,
      headers: { authorization: adminAuth.authorization },
    });
    expect(adminWithdrawApproved.statusCode).toBe(200);
    expect(adminWithdrawApproved.json().data.status).toBe('WITHDRAWN');
  });

  describe('registration plans', () => {
    beforeEach(() => {
      mockStore.users.forEach((user) => (user.isPartner = false));
    });

    // Looked up every time: a rolled-back mock transaction replaces the stored rows.
    const setUser = (id: string, changes: Partial<User>) =>
      Object.assign(mockStore.users.find((user) => user.id === id)!, changes);

    const planTeam = (division: string, teamName: string) => ({
      division,
      teamName,
      captainName: 'Plan Captain',
      captainEmail: 'captain@acme.lk',
      captainPhone: '+94771111111',
    });

    async function createPlan(
      plan: string,
      planTeams: ReturnType<typeof planTeam>[],
      userId = CAPTAIN_1_ID,
      emailVerified = true,
    ) {
      const { authorization } = await createBearerAuthHeader({ userId, emailVerified });
      return app.inject({
        method: 'POST',
        url: '/api/v1/teams/plans',
        headers: { authorization },
        payload: { plan, organizationName: 'Acme Tech', teams: planTeams },
      });
    }

    const comboTeams = [
      planTeam('MENS_INDUSTRY', 'Acme Men'),
      planTeam('WOMENS_INDUSTRY', 'Acme Women'),
    ];

    it('lists the plans publicly', async () => {
      const res = await app.inject({ method: 'GET', url: '/api/v1/public/how-to-register' });
      const plans = res.json().data.registrationPlans;
      expect(Object.fromEntries(plans.map((p: { code: string; totalFeeLkr: number }) => [p.code, p.totalFeeLkr]))).toEqual({
        SINGLE_MENS: 30000,
        SINGLE_WOMENS: 30000,
        COMBO: 50000,
        MENS_2: 55000,
        WOMENS_2: 55000,
        MENS_2_WOMENS_1: 75000,
        MENS_1_WOMENS_2: 75000,
        MENS_2_WOMENS_2: 90000,
        MENS_2_BRONZE: 80000,
        WOMENS_2_BRONZE: 80000,
        MENS_2_WOMENS_1_BRONZE: 100000,
        MENS_1_WOMENS_2_BRONZE: 100000,
        MENS_2_WOMENS_2_BRONZE: 100000,
      });
      expect(plans.find((p: { code: string }) => p.code === 'MENS_2_WOMENS_2_BRONZE')).toMatchObject({
        label: "Two men's teams + two women's teams + Bronze Partnership",
        teamFeeLkr: 50000,
        partnerFeeLkr: 50000,
        includesBronzePartnership: true,
        freeTeams: 2,
      });
      expect(plans.find((p: { code: string }) => p.code === 'MENS_2')).toMatchObject({
        partnerFeeLkr: 0,
        includesBronzePartnership: false,
        freeTeams: 0,
      });
    });

    async function pay(
      teamId: string,
      paidAmountLkr: number,
      actor: Parameters<typeof createBearerAuthHeader>[0] = { userId: CAPTAIN_1_ID },
    ) {
      const stagingKey = `staging/slips/${randomUUID()}.jpg`;
      mockStagingBlobs.set(stagingKey, await createSampleJpegBuffer());
      const { authorization } = await createBearerAuthHeader(actor);
      return app.inject({
        method: 'POST',
        url: `/api/v1/teams/${teamId}/payment-slips`,
        headers: { authorization },
        payload: {
          stagingKey,
          bankName: 'Bank of Ceylon',
          paymentMethod: 'BANK_TRANSFER',
          referenceNumber: 'PLAN-1',
          paidAmountLkr,
          paidAt: new Date().toISOString(),
        },
      });
    }

    async function submit(teamId: string, idPrefix: string) {
      const { authorization } = await createBearerAuthHeader({ userId: CAPTAIN_1_ID });
      const squad = await app.inject({
        method: 'PUT',
        url: `/api/v1/teams/${teamId}/players`,
        headers: { authorization },
        payload: { players: buildValidPlayers(idPrefix) },
      });
      expect(squad.statusCode).toBe(200);
      return app.inject({
        method: 'POST',
        url: `/api/v1/teams/${teamId}/submit`,
        headers: { authorization },
      });
    }

    it('creates a combo, and one full payment covers both teams', async () => {
      const res = await createPlan('COMBO', comboTeams);
      expect(res.statusCode).toBe(201);
      const { data } = res.json();
      expect(data).toMatchObject({ plan: 'COMBO', totalFeeLkr: 50000, amountDueLkr: 50000 });
      expect(data.teams.map((t: Team) => t.feeAmountLkr)).toEqual([25000, 25000]);

      expect((await pay(data.teams[0].id, 50000)).statusCode).toBe(201);
      expect((await submit(data.teams[0].id, '19990000000')).statusCode).toBe(200);
      expect((await submit(data.teams[1].id, '19980000000')).statusCode).toBe(200);
    });

    async function asAdmin(method: 'POST' | 'GET', url: string, payload?: object) {
      const { authorization } = await createBearerAuthHeader({ userId: ADMIN_ID, role: 'ADMIN' });
      return app.inject({ method, url: `/api/v1/admin${url}`, headers: { authorization }, payload });
    }
    const approve = (teamId: string) =>
      asAdmin('POST', `/teams/${teamId}/review`, { decision: 'APPROVE' });

    it('accepts a submission before payment, but approval needs the full plan price', async () => {
      const { data } = (await createPlan('COMBO', comboTeams)).json();
      const teamId = data.teams[1].id;
      expect((await submit(teamId, '19990000000')).statusCode).toBe(200);
      expect((await approve(teamId)).json().error.code).toBe('PAYMENT_SLIP_REQUIRED');

      // Slips can still be uploaded after submitting, and count for the whole plan.
      const admin = { userId: ADMIN_ID, role: 'ADMIN' } as const;
      expect((await pay(teamId, 30000)).statusCode).toBe(201);
      const short = await approve(teamId);
      expect(short.statusCode).toBe(409);
      expect(short.json().error.code).toBe('PLAN_PAYMENT_INCOMPLETE');

      await pay(data.teams[0].id, 20000, admin);
      expect((await approve(teamId)).statusCode).toBe(200);
    });

    describe('incomplete squads and edits after submitting', () => {
      const captain = { userId: CAPTAIN_1_ID };
      const stored = (id: string) => mockStore.teams.find((team) => team.id === id)!;
      const squadOf = (id: string) =>
        mockStore.players.filter((player) => player.teamId === id).map((p) => p.fullName);

      async function asCaptain(method: 'POST' | 'PUT' | 'PATCH', url: string, payload?: object) {
        const { authorization } = await createBearerAuthHeader(captain);
        return app.inject({ method, url: `/api/v1${url}`, headers: { authorization }, payload });
      }
      const putSquad = (id: string, squad: object[]) =>
        asCaptain('PUT', `/teams/${id}/players`, { players: squad });
      const patch = (id: string, details: object) => asCaptain('PATCH', `/teams/${id}`, details);
      const reviewChanges = (id: string, body: object) =>
        asAdmin('POST', `/teams/${id}/changes/review`, {
          requestedAt: stored(id).pendingChanges?.requestedAt,
          ...body,
        });

      async function submittedTeam() {
        const { data } = (await createPlan('SINGLE_MENS', [comboTeams[0]!])).json();
        const id = data.teams[0].id as string;
        expect((await asCaptain('POST', `/teams/${id}/submit`)).statusCode).toBe(200);
        return id;
      }

      it('submits with no players, and saves a partial squad with unknown IDs', async () => {
        const { data } = (await createPlan('COMBO', comboTeams)).json();
        expect((await asCaptain('POST', `/teams/${data.teams[0].id}/submit`)).statusCode).toBe(200);

        const partial = [
          { fullName: 'Known Name', role: 'BATTER', identifierType: 'NIC' },
          { fullName: 'Another Name', role: 'BOWLER', identifierType: 'NIC', identifierNumber: '' },
        ];
        // Two players without an ID are not duplicates of each other.
        const saved = await putSquad(data.teams[1].id, partial);
        expect(saved.statusCode).toBe(200);
        expect(saved.json().data.players[0].identifierNumber).toBe('');
        expect((await asCaptain('POST', `/teams/${data.teams[1].id}/submit`)).statusCode).toBe(200);
      });

      it('keeps the team unchanged until an admin accepts the edits', async () => {
        const id = await submittedTeam();
        const squad = buildValidPlayers('19990000000').slice(0, 3);
        const put = await putSquad(id, squad);
        expect(put.statusCode).toBe(200);
        expect(put.json().data.players).toEqual([]);
        expect((await patch(id, { teamName: 'New Name', captainPhone: '+94770001111' })).statusCode).toBe(200);

        expect(stored(id).teamName).toBe('Acme Men');
        expect(squadOf(id)).toEqual([]);
        expect(stored(id).pendingChanges).toMatchObject({
          details: { teamName: 'New Name', captainPhone: '+94770001111' },
          players: [{ fullName: 'Player 1' }, { fullName: 'Player 2' }, { fullName: 'Player 3' }],
        });

        const accepted = await reviewChanges(id, { decision: 'ACCEPT' });
        expect(accepted.statusCode).toBe(200);
        expect(accepted.json().data).toMatchObject({
          status: 'PENDING_VERIFICATION',
          teamName: 'New Name',
          captainPhone: '+94770001111',
          pendingChanges: null,
        });
        expect(squadOf(id)).toEqual(['Player 1', 'Player 2', 'Player 3']);
        expect(mockStore.auditLogs.at(-1)).toMatchObject({
          action: 'TEAM_EDIT_ACCEPTED',
          actorUserId: ADMIN_ID,
        });
      });

      it('drops declined edits and shows the captain why', async () => {
        const id = await submittedTeam();
        await patch(id, { teamName: 'Bad Name' });
        expect((await reviewChanges(id, { decision: 'DECLINE' })).statusCode).toBe(400);
        const res = await reviewChanges(id, { decision: 'DECLINE', notes: 'Pick another name' });
        expect(res.statusCode).toBe(200);
        expect(stored(id)).toMatchObject({
          teamName: 'Acme Men',
          pendingChanges: null,
          reviewNotes: 'Pick another name',
        });
      });

      it('does not let an admin accept edits newer than the ones reviewed', async () => {
        const id = await submittedTeam();
        await patch(id, { teamName: 'First' });
        const seen = stored(id).pendingChanges!.requestedAt;
        await new Promise((resolve) => setTimeout(resolve, 5));
        await patch(id, { teamName: 'Second' });

        const stale = await reviewChanges(id, { decision: 'ACCEPT', requestedAt: seen });
        expect(stale.statusCode).toBe(409);
        expect(stale.json().error.code).toBe('PENDING_CHANGES_OUTDATED');
        expect(stored(id).teamName).toBe('Acme Men');
      });

      it('clears the request when the captain changes the value back', async () => {
        const id = await submittedTeam();
        await patch(id, { teamName: 'Oops' });
        await patch(id, { teamName: 'Acme Men' });
        expect(stored(id).pendingChanges).toBeNull();
      });

      it('lets only admins accept edits, and applies admin edits at once', async () => {
        const id = await submittedTeam();
        await patch(id, { teamName: 'Mine' });
        for (const actor of [captain, { userId: REVIEWER_ID, role: 'REVIEWER' as const }]) {
          const { authorization } = await createBearerAuthHeader(actor);
          const res = await app.inject({
            method: 'POST',
            url: `/api/v1/admin/teams/${id}/changes/review`,
            headers: { authorization },
            payload: { decision: 'ACCEPT', requestedAt: stored(id).pendingChanges!.requestedAt },
          });
          expect(res.statusCode).toBe(403);
        }

        const { authorization } = await createBearerAuthHeader({ userId: ADMIN_ID, role: 'ADMIN' });
        await app.inject({
          method: 'PATCH',
          url: `/api/v1/teams/${id}`,
          headers: { authorization },
          payload: { captainName: 'Set By Admin' },
        });
        expect(stored(id)).toMatchObject({
          captainName: 'Set By Admin',
          pendingChanges: { details: { teamName: 'Mine' } },
        });
      });
    });

    it('lets an admin complete and submit a captain draft after registration closes', async () => {
      const { data } = (await createPlan('COMBO', comboTeams)).json();
      const teamId = data.teams[0].id;
      mockStore.eventConfigs[0]!.registrationCloseAt = new Date(Date.now() - 1000);

      const late = await submit(teamId, '19990000000');
      expect(late.statusCode).toBe(403);
      expect(late.json().error.code).toBe('REGISTRATION_CLOSED');

      const admin = { userId: ADMIN_ID, role: 'ADMIN' } as const;
      const { authorization } = await createBearerAuthHeader(admin);
      expect((await pay(teamId, 50000, admin)).statusCode).toBe(201);
      const submitAsAdmin = (id: string) =>
        app.inject({
          method: 'POST',
          url: `/api/v1/teams/${id}/submit`,
          headers: { authorization },
        });

      const renamed = await app.inject({
        method: 'PATCH',
        url: `/api/v1/teams/${teamId}`,
        headers: { authorization },
        payload: { teamName: 'Fixed By Committee' },
      });
      expect(renamed.statusCode).toBe(200);

      const res = await submitAsAdmin(teamId);
      expect(res.statusCode).toBe(200);
      expect(res.json().data).toMatchObject({
        status: 'PENDING_VERIFICATION',
        teamName: 'Fixed By Committee',
      });
      expect(
        mockStore.auditLogs.find((a) => a.action === 'TEAM_SUBMITTED' && a.entityId === teamId),
      ).toMatchObject({ actorUserId: ADMIN_ID });
    });

    it('upgrades an approved single team to a combo for the difference', async () => {
      const single = (await createPlan('SINGLE_MENS', [comboTeams[0]!])).json().data;
      await pay(single.teams[0].id, 30000);
      mockStore.teams[0]!.status = 'APPROVED';

      const res = await createPlan('COMBO', [comboTeams[1]!]);
      expect(res.statusCode).toBe(201);
      const { data } = res.json();
      expect(data).toMatchObject({
        registrationGroupId: single.registrationGroupId,
        totalFeeLkr: 50000,
        amountDueLkr: 20000,
      });
      expect(data.teams).toHaveLength(2);
      expect(mockStore.teams[0]).toMatchObject({ status: 'APPROVED', planTotalLkr: 50000 });

      const womens = data.teams[1].id;
      expect((await submit(womens, '19990000000')).statusCode).toBe(200);
      expect((await approve(womens)).json().error.code).toBe('PLAN_PAYMENT_INCOMPLETE');
      await pay(womens, 20000, { userId: ADMIN_ID, role: 'ADMIN' });
      expect((await approve(womens)).statusCode).toBe(200);
    });

    it('registers a Bronze plan at the partnership price and requires full payment', async () => {
      const res = await createPlan('MENS_2_BRONZE', [
        comboTeams[0]!,
        planTeam('MENS_INDUSTRY', 'Acme Men B'),
      ]);
      expect(res.statusCode).toBe(201);
      const { data } = res.json();
      expect(data).toMatchObject({ plan: 'MENS_2_BRONZE', totalFeeLkr: 80000, amountDueLkr: 80000 });
      expect(data.teams.map((t: Team) => t.feeAmountLkr)).toEqual([40000, 40000]);

      await pay(data.teams[0].id, 55000);
      expect((await submit(data.teams[0].id, '19990000000')).statusCode).toBe(200);
      expect((await approve(data.teams[0].id)).json().error.code).toBe('PLAN_PAYMENT_INCOMPLETE');
    });

    it('upgrades from a plain plan to a Bronze plan for the difference', async () => {
      const combo = (await createPlan('COMBO', comboTeams)).json().data;
      await pay(combo.teams[0].id, 50000);

      const res = await createPlan('MENS_2_WOMENS_1_BRONZE', [planTeam('MENS_INDUSTRY', 'Acme Men B')]);
      expect(res.statusCode).toBe(201);
      expect(res.json().data).toMatchObject({ totalFeeLkr: 100000, amountDueLkr: 50000 });
    });

    it('keeps the Bronze Partnership when a Bronze plan is upgraded', async () => {
      await createPlan('MENS_2_BRONZE', [comboTeams[0]!, planTeam('MENS_INDUSTRY', 'Acme Men B')]);

      const plain = await createPlan('MENS_2_WOMENS_1', [comboTeams[1]!]);
      expect(plain.statusCode).toBe(400);
      expect(plain.json().error.details[0].issue).toBe('BRONZE_PLAN_REQUIRED');
      expect(mockStore.teams).toHaveLength(2);

      const bronze = await createPlan('MENS_2_WOMENS_1_BRONZE', [comboTeams[1]!]);
      expect(bronze.statusCode).toBe(201);
      expect(bronze.json().data).toMatchObject({ totalFeeLkr: 100000, amountDueLkr: 100000 });
    });

    it('splits the plan total across its teams without losing rupees', async () => {
      const res = await createPlan('MENS_2_WOMENS_1', [
        ...comboTeams,
        planTeam('MENS_INDUSTRY', 'Acme Men B'),
      ]);
      const fees = res.json().data.teams.map((t: Team) => t.feeAmountLkr);
      expect(fees).toEqual([25000, 25000, 25000]);
      expect(splitPlanFee(100000, 3)).toEqual([33334, 33333, 33333]);
    });

    it('charges only the difference when a combo grows to two men and two women', async () => {
      const combo = (await createPlan('COMBO', comboTeams)).json().data;
      await pay(combo.teams[0].id, 50000);

      const res = await createPlan('MENS_2_WOMENS_2', [
        planTeam('MENS_INDUSTRY', 'Acme Men B'),
        planTeam('WOMENS_INDUSTRY', 'Acme Women B'),
      ]);
      expect(res.statusCode).toBe(201);
      expect(res.json().data).toMatchObject({ totalFeeLkr: 90000, amountDueLkr: 40000 });
    });

    it('rejects mismatched teams, and creates nothing when a team name is duplicated', async () => {
      const mismatch = await createPlan('COMBO', [comboTeams[0]!]);
      expect(mismatch.statusCode).toBe(400);
      expect(mismatch.json().error.details[0].issue).toBe('PLAN_TEAMS_MISMATCH');

      const duplicate = await createPlan('MENS_2', [comboTeams[0]!, comboTeams[0]!]);
      expect(duplicate.statusCode).toBe(409);
      expect(duplicate.json().error.code).toBe('DUPLICATE_TEAM_NAME');
      expect(mockStore.teams).toHaveLength(0);
    });

    it('shares one registration between colleagues but not between companies', async () => {
      await createPlan('COMBO', comboTeams);
      const otherTeam = [planTeam('MENS_INDUSTRY', 'Other Men')];

      setUser(CAPTAIN_2_ID, { email: 'colleague@acme.lk' });
      const colleague = await createPlan('SINGLE_MENS', otherTeam, CAPTAIN_2_ID);
      expect(colleague.statusCode).toBe(409);
      expect(colleague.json().error.code).toBe('COMPANY_ALREADY_REGISTERED');

      setUser(CAPTAIN_2_ID, { email: 'someone@gmail.com', organizationName: ' ACME  tech ' });
      expect((await createPlan('SINGLE_MENS', otherTeam, CAPTAIN_2_ID)).statusCode).toBe(409);

      setUser(CAPTAIN_2_ID, { organizationName: 'Beta Corp' });
      expect((await createPlan('SINGLE_MENS', otherTeam, CAPTAIN_2_ID)).statusCode).toBe(201);
    });

    it('limits plans to verified, non-partner company accounts', async () => {
      const unverified = await createPlan('COMBO', comboTeams, CAPTAIN_1_ID, false);
      expect(unverified.json().error.code).toBe('EMAIL_NOT_VERIFIED');

      setUser(CAPTAIN_1_ID, { isPartner: true });
      expect((await createPlan('COMBO', comboTeams)).json().error.code).toBe('PARTNER_ACCOUNT');

      setUser(CAPTAIN_1_ID, { isPartner: false, organizationType: 'UNIVERSITY' });
      expect((await createPlan('COMBO', comboTeams)).json().error.code).toBe(
        'COMPANY_ACCOUNT_REQUIRED',
      );
    });

    it('stops company accounts adding single teams outside a plan', async () => {
      const { authorization } = await createBearerAuthHeader({ userId: CAPTAIN_1_ID });
      const addTeam = (division: string) =>
        app.inject({
          method: 'POST',
          url: '/api/v1/teams',
          headers: { authorization },
          payload: { ...planTeam(division, 'Solo Team'), organizationName: 'Acme Tech' },
        });

      expect((await addTeam('MENS_INDUSTRY')).json().error.code).toBe('PLAN_REQUIRED');
      expect((await addTeam('MENS_UNIVERSITY')).json().error.code).toBe('DIVISION_NOT_ALLOWED');
    });

    describe('changing plan', () => {
      // A fresh app, so the slip upload rate limit (10 an hour) is not used up by the tests above.
      let sharedApp: FastifyInstance;
      beforeAll(async () => {
        sharedApp = app;
        app = await buildApp();
        await app.ready();
      }, 20_000);
      afterAll(async () => {
        await app.close();
        app = sharedApp;
      });

      async function changePlan(
        plan: string,
        keepTeamIds: string[],
        newTeams: ReturnType<typeof planTeam>[] = [],
        userId = CAPTAIN_1_ID,
      ) {
        const { authorization } = await createBearerAuthHeader({ userId });
        return app.inject({
          method: 'POST',
          url: '/api/v1/teams/plans/change',
          headers: { authorization },
          payload: { plan, keepTeamIds, teams: newTeams },
        });
      }

      const storedTeam = (id: string) => mockStore.teams.find((team) => team.id === id)!;
      const slipsOf = (id: string) => mockStore.paymentSlips.filter((slip) => slip.teamId === id);

      it('moves a paid single team to two teams with the Bronze Partnership for the difference', async () => {
        const single = (await createPlan('SINGLE_MENS', [comboTeams[0]!])).json().data;
        const mensId = single.teams[0].id;
        await pay(mensId, 30000);
        expect((await submit(mensId, '19990000000')).statusCode).toBe(200);

        const res = await changePlan('MENS_2_BRONZE', [mensId], [
          planTeam('MENS_INDUSTRY', 'Acme Men B'),
        ]);
        expect(res.statusCode).toBe(200);
        const { data } = res.json();
        expect(data).toMatchObject({
          registrationGroupId: single.registrationGroupId,
          plan: 'MENS_2_BRONZE',
          totalFeeLkr: 80000,
          amountDueLkr: 50000,
          creditLkr: 0,
          withdrawnTeamIds: [],
        });
        expect(storedTeam(mensId)).toMatchObject({
          status: 'PENDING_VERIFICATION',
          registrationPlan: 'MENS_2_BRONZE',
          planTotalLkr: 80000,
          feeAmountLkr: 40000,
        });

        const newId = data.teams[1].id;
        expect(slipsOf(newId)).toHaveLength(1);
        expect((await submit(newId, '19980000000')).statusCode).toBe(200);
        expect((await approve(newId)).json().error.code).toBe('PLAN_PAYMENT_INCOMPLETE');
        await pay(newId, 50000);
        expect((await approve(newId)).statusCode).toBe(200);
      });

      it('moves to a smaller plan, withdraws the team left out, and keeps its payment', async () => {
        const plan = (
          await createPlan('MENS_2_WOMENS_1', [...comboTeams, planTeam('MENS_INDUSTRY', 'Acme Men B')])
        ).json().data;
        const [mens, womens, mensB] = plan.teams.map((team: Team) => team.id);
        await pay(mensB, 75000);

        const res = await changePlan('COMBO', [mens, womens]);
        expect(res.statusCode).toBe(200);
        expect(res.json().data).toMatchObject({
          totalFeeLkr: 50000,
          amountDueLkr: 0,
          creditLkr: 25000,
          withdrawnTeamIds: [mensB],
        });
        expect(storedTeam(mensB)).toMatchObject({
          status: 'WITHDRAWN',
          registrationGroupId: null,
          registrationPlan: null,
        });
        expect(storedTeam(mens)).toMatchObject({ registrationPlan: 'COMBO', feeAmountLkr: 25000 });
        expect(slipsOf(mens)).toHaveLength(1);
        expect(slipsOf(womens)).toHaveLength(1);
        expect((await submit(mens, '19990000000')).statusCode).toBe(200);
        expect(
          mockStore.auditLogs.some((log) => log.action === 'REGISTRATION_PLAN_CHANGED'),
        ).toBe(true);
      });

      it("swaps a men's team for a women's team and carries the payment over", async () => {
        const single = (await createPlan('SINGLE_MENS', [comboTeams[0]!])).json().data;
        const mensId = single.teams[0].id;
        await pay(mensId, 30000);

        const res = await changePlan('SINGLE_WOMENS', [], [comboTeams[1]!]);
        expect(res.statusCode).toBe(200);
        const { data } = res.json();
        expect(data).toMatchObject({ plan: 'SINGLE_WOMENS', amountDueLkr: 0, withdrawnTeamIds: [mensId] });

        const womensId = data.teams[0].id;
        expect(storedTeam(womensId)).toMatchObject({
          division: 'WOMENS_INDUSTRY',
          registrationGroupId: single.registrationGroupId,
        });
        expect(slipsOf(womensId)).toHaveLength(1);
        expect((await submit(womensId, '19990000000')).statusCode).toBe(200);
      });

      it('reopens submitted teams when a same-size change costs more', async () => {
        const plan = (
          await createPlan('MENS_2', [comboTeams[0]!, planTeam('MENS_INDUSTRY', 'Acme Men B')])
        ).json().data;
        const [first, second] = plan.teams.map((team: Team) => team.id);
        await pay(first, 55000);
        expect((await submit(first, '19990000000')).statusCode).toBe(200);
        expect((await submit(second, '19980000000')).statusCode).toBe(200);

        const res = await changePlan('MENS_2_BRONZE', [first, second]);
        expect(res.statusCode).toBe(200);
        expect(res.json().data).toMatchObject({ totalFeeLkr: 80000, amountDueLkr: 25000 });
        expect(storedTeam(first).status).toBe('DRAFT');
        expect(storedTeam(second).status).toBe('DRAFT');

        await pay(first, 25000);
        expect((await submit(first, '19990000000')).statusCode).toBe(200);
        expect((await submit(second, '19980000000')).statusCode).toBe(200);
      });

      it('keeps submitted teams submitted when nothing more is due', async () => {
        const plan = (
          await createPlan('MENS_2_BRONZE', [comboTeams[0]!, planTeam('MENS_INDUSTRY', 'Acme Men B')])
        ).json().data;
        const [first, second] = plan.teams.map((team: Team) => team.id);
        await pay(first, 80000);
        expect((await submit(first, '19990000000')).statusCode).toBe(200);

        const res = await changePlan('MENS_2', [first, second]);
        expect(res.json().data).toMatchObject({ amountDueLkr: 0, creditLkr: 25000 });
        expect(storedTeam(first).status).toBe('PENDING_VERIFICATION');
      });

      it('locks the plan once a team is approved', async () => {
        const combo = (await createPlan('COMBO', comboTeams)).json().data;
        storedTeam(combo.teams[0].id).status = 'APPROVED';

        const res = await changePlan('SINGLE_WOMENS', [combo.teams[1].id]);
        expect(res.statusCode).toBe(409);
        expect(res.json().error.code).toBe('PLAN_CHANGE_LOCKED');
        expect(storedTeam(combo.teams[0].id).registrationPlan).toBe('COMBO');
      });

      it('rejects unchanged plans, teams of other captains, and accounts with no registration', async () => {
        const combo = (await createPlan('COMBO', comboTeams)).json().data;
        const ids = combo.teams.map((team: Team) => team.id);

        const unchanged = await changePlan('COMBO', ids);
        expect(unchanged.json().error.details[0].issue).toBe('PLAN_UNCHANGED');

        const mismatch = await changePlan('MENS_2', ids);
        expect(mismatch.json().error.details[0].issue).toBe('PLAN_TEAMS_MISMATCH');

        setUser(CAPTAIN_2_ID, { organizationName: 'Beta Corp' });
        const other = (
          await createPlan('SINGLE_MENS', [planTeam('MENS_INDUSTRY', 'Beta Men')], CAPTAIN_2_ID)
        ).json().data;
        const foreign = await changePlan('MENS_2', [ids[0], other.teams[0].id]);
        expect(foreign.json().error.details[0].issue).toBe('INVALID_KEEP_TEAMS');

        storedTeam(other.teams[0].id).status = 'WITHDRAWN';
        const none = await changePlan(
          'SINGLE_MENS',
          [],
          [planTeam('MENS_INDUSTRY', 'Beta Men B')],
          CAPTAIN_2_ID,
        );
        expect(none.statusCode).toBe(404);
        expect(none.json().error.code).toBe('NO_REGISTRATION');
      });
    });
  });
});
