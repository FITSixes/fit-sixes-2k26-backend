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
  mediaAssets,
  partners,
  sessions,
  siteStats,
  users,
  winners,
  type Announcement,
  type AuditLog,
  type DivisionsConfig,
  type EventConfig,
  type MediaAsset,
  type Partner,
  type Session,
  type SiteStat,
  type User,
  type Winner,
} from '../../src/db/schema/index.js';
import { createBearerAuthHeader } from '../helpers/auth.js';
import type * as storageServiceModule from '../../src/services/storage.service.js';

interface AdminStore {
  users: User[];
  sessions: Session[];
  eventConfigs: EventConfig[];
  winners: Winner[];
  partners: Partner[];
  mediaAssets: MediaAsset[];
  siteStats: SiteStat[];
  announcements: Announcement[];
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
  division: 'division',
  title: 'title',
  team_name: 'teamName',
  runner_up_team_name: 'runnerUpTeamName',
  image_url: 'imageUrl',
  sort_order: 'sortOrder',
  is_published: 'isPublished',
  name: 'name',
  tier: 'tier',
  logo_url: 'logoUrl',
  website_url: 'websiteUrl',
  dark_background: 'darkBackground',
  alt_text: 'altText',
  caption: 'caption',
  gallery_column: 'galleryColumn',
  gallery_order: 'galleryOrder',
  show_in_ring: 'showInRing',
  ring_order: 'ringOrder',
  width: 'width',
  height: 'height',
  key: 'key',
  label: 'label',
  manual_value: 'manualValue',
  suffix: 'suffix',
  background_image_url: 'backgroundImageUrl',
  mode: 'mode',
  computed_source: 'computedSource',
  body: 'body',
  severity: 'severity',
  target_audience: 'targetAudience',
  is_pinned: 'isPinned',
  published_at: 'publishedAt',
  created_by: 'createdBy',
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

  const ilikeMatch = expr.match(/^(.+?)\s+ilike\s+\$(\d+)$/i);
  if (ilikeMatch?.[1] && ilikeMatch[2]) {
    const key = resolveColKey(ilikeMatch[1]);
    const rawPattern = String(params[Number(ilikeMatch[2]) - 1] ?? '');
    const needle = rawPattern.replace(/^%|%$/g, '').toLowerCase();
    const val = row[key];
    return typeof val === 'string' && val.toLowerCase().includes(needle);
  }

  const eqMatch = expr.match(/^(.+?)\s*=\s*\$(\d+)$/);
  if (eqMatch?.[1] && eqMatch[2]) {
    const key = resolveColKey(eqMatch[1]);
    const expected = params[Number(eqMatch[2]) - 1];
    return row[key] === expected;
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
const STAT_ID = '55555555-5555-4555-8555-555555555551';
const EVENT_CONFIG_ID = '66666666-6666-4666-8666-666666666661';

function createInitialStore(): AdminStore {
  const now = new Date('2026-11-01T10:00:00.000Z');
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
        email: 'captain@uom.lk',
        passwordHash: 'hash',
        fullName: 'Team Captain',
        phone: '+94770000003',
        organizationType: 'UNIVERSITY',
        organizationName: 'UoM',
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
    sessions: [
      {
        id: '77777777-7777-4777-8777-777777777771',
        userId: CAPTAIN_ID,
        refreshTokenHash: 'cap-session-1',
        userAgent: 'Vitest',
        ipAddress: '127.0.0.1',
        expiresAt: new Date(Date.now() + 86_400_000),
        revokedAt: null,
        createdAt: now,
      },
      {
        id: '77777777-7777-4777-8777-777777777772',
        userId: CAPTAIN_ID,
        refreshTokenHash: 'cap-session-2',
        userAgent: 'Vitest',
        ipAddress: '127.0.0.1',
        expiresAt: new Date(Date.now() + 86_400_000),
        revokedAt: null,
        createdAt: now,
      },
      {
        id: '77777777-7777-4777-8777-777777777773',
        userId: REVIEWER_ID,
        refreshTokenHash: 'rev-session-1',
        userAgent: 'Vitest',
        ipAddress: '127.0.0.1',
        expiresAt: new Date(Date.now() + 86_400_000),
        revokedAt: null,
        createdAt: now,
      },
    ],
    eventConfigs: [
      {
        id: EVENT_CONFIG_ID,
        editionYear: 2026,
        eventName: 'FIT Sixes 2K26',
        eventStartAt: null,
        timezone: 'Asia/Colombo',
        heroBadgeText: 'Date announcing soon',
        isPreviewMode: true,
        previewNoticeText: 'Design preview, not the live site',
        registrationOpenAt: null,
        registrationCloseAt: null,
        squadLockAt: null,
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
    winners: [],
    partners: [],
    mediaAssets: [],
    siteStats: [
      {
        id: STAT_ID,
        key: 'undergraduates',
        label: 'Undergraduates',
        manualValue: 1000,
        suffix: '+',
        backgroundImageUrl: 'https://cdn.fitsixes.lk/stats/undergrads.webp',
        mode: 'MANUAL',
        computedSource: 'PARTICIPANTS',
        sortOrder: 1,
        isPublished: true,
      },
    ],
    announcements: [],
    auditLogs: [],
  };
}

let store: AdminStore = createInitialStore();
let samplePngBuffer: Buffer;
let mockedStagingBuffer: Buffer | null = null;
const revalidationCalls: string[][] = [];
const uploadedPublicObjects: Array<{ key: string; contentType: string; size: number }> = [];
const deletedStorageObjects: Array<{ bucket: string; key: string }> = [];

function getTableRows(table: unknown): Record<string, unknown>[] {
  if (table === users) return store.users as unknown as Record<string, unknown>[];
  if (table === sessions) return store.sessions as unknown as Record<string, unknown>[];
  if (table === eventConfigs) return store.eventConfigs as unknown as Record<string, unknown>[];
  if (table === winners) return store.winners as unknown as Record<string, unknown>[];
  if (table === partners) return store.partners as unknown as Record<string, unknown>[];
  if (table === mediaAssets) return store.mediaAssets as unknown as Record<string, unknown>[];
  if (table === siteStats) return store.siteStats as unknown as Record<string, unknown>[];
  if (table === announcements) return store.announcements as unknown as Record<string, unknown>[];
  if (table === auditLogs) return store.auditLogs as unknown as Record<string, unknown>[];
  throw new Error('Unsupported table in admin integration test DB mock');
}

function compareSortableValues(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime();
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  return String(a).localeCompare(String(b));
}

function createInMemoryAdminDb() {
  return {
    execute: async () => [{ '?column?': 1 }],
    select: (fields?: Record<string, unknown>) => ({
      from: (table: unknown) => {
        let whereClause: SQL | undefined;
        let limitValue: number | undefined;
        let offsetValue: number | undefined;
        let orderSpecs: Array<{ key: string; dir: 'asc' | 'desc' }> = [];
        let reverseOrder = false;

        const run = () => {
          let rows = getTableRows(table).filter((r) => matchesWhere(r, whereClause));
          if (fields && 'count' in fields) {
            return [{ count: rows.length }];
          }
          if (reverseOrder) {
            rows = [...rows].reverse();
          } else if (orderSpecs.length > 0) {
            rows = [...rows].sort((a, b) => {
              for (const spec of orderSpecs) {
                const cmp = compareSortableValues(a[spec.key], b[spec.key]);
                if (cmp !== 0) {
                  return spec.dir === 'asc' ? cmp : -cmp;
                }
              }
              return 0;
            });
          }
          const start = offsetValue ?? 0;
          const end = limitValue !== undefined ? start + limitValue : undefined;
          return rows.slice(start, end).map((r) => ({ ...r }));
        };

        const chain: Record<string, unknown> = {
          where(cond: SQL) {
            whereClause = cond;
            return chain;
          },
          orderBy(...cols: unknown[]) {
            if (table === auditLogs) {
              reverseOrder = true;
              return chain;
            }
            orderSpecs = cols
              .map((col) => {
                if (!col || typeof col !== 'object') return null;
                const { sql: orderSql } = dialect.sqlToQuery(col as SQL);
                const match = orderSql.trim().match(/^(.+?)\s+(asc|desc)$/i);
                if (!match?.[1] || !match[2]) return null;
                return {
                  key: resolveColKey(match[1]),
                  dir: match[2].toLowerCase() as 'asc' | 'desc',
                };
              })
              .filter((spec): spec is { key: string; dir: 'asc' | 'desc' } => spec !== null);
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
    delete: (table: unknown) => ({
      where: (cond: SQL) => {
        const rows = getTableRows(table);
        const deleted: Record<string, unknown>[] = [];
        for (let i = rows.length - 1; i >= 0; i--) {
          const row = rows[i]!;
          if (matchesWhere(row, cond)) {
            deleted.push({ ...row });
            rows.splice(i, 1);
          }
        }
        return {
          returning: () => Promise.resolve(deleted),
        };
      },
    }),
  };
}

vi.mock('../../src/db/index.js', () => ({
  db: createInMemoryAdminDb(),
  withTransaction: vi.fn(),
  pingDatabase: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../src/services/revalidation.service.js', () => ({
  triggerRevalidation: vi.fn(async (tags: string[]) => {
    revalidationCalls.push(tags);
    return true;
  }),
}));

vi.mock('../../src/services/storage.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof storageServiceModule>();
  return {
    ...actual,
    createStagingUploadUrl: vi.fn(async (input) => {
      if (input.contentLength > (input.maxBytes ?? 10 * 1024 * 1024)) {
        const { AppError } = await import('../../src/lib/errors.js');
        throw new AppError('File size exceeds maximum allowed limit', 413, 'PAYLOAD_TOO_LARGE');
      }
      return {
        uploadUrl: 'https://r2.example.com/presigned-put',
        key: `${input.keyPrefix ?? 'staging/media'}/mock-staging-key.png`,
        bucket: 'fit-sixes-private',
        expiresIn: 300,
        contentType: input.contentType,
        maxBytes: input.maxBytes ?? 10 * 1024 * 1024,
      };
    }),
    getObjectBuffer: vi.fn(async () => mockedStagingBuffer ?? samplePngBuffer),
    uploadToPublicBucket: vi.fn(async (key: string, body: Buffer, contentType: string) => {
      uploadedPublicObjects.push({ key, contentType, size: body.length });
      return `https://cdn.fitsixes.lk/${key}`;
    }),
    deleteObject: vi.fn(async (bucket: string, key: string) => {
      deletedStorageObjects.push({ bucket, key });
    }),
  };
});

const { buildApp } = await import('../../src/app.js');

function buildMultipartPayload(fields: Record<string, string>, fileBuffer: Buffer, filename = 'photo.png') {
  const boundary = '----FitSixesTestBoundary12345';
  const chunks: Buffer[] = [];

  for (const [name, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`,
        'utf8',
      ),
    );
  }

  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: image/png\r\n\r\n`,
      'utf8',
    ),
  );
  chunks.push(fileBuffer);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'));

  return {
    payload: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe('Admin CMS integration (/api/v1/admin/*)', () => {
  let app: FastifyInstance;
  let adminAuth: string;
  let reviewerAuth: string;
  let captainAuth: string;
  let scorerAuth: string;

  beforeAll(async () => {
    samplePngBuffer = await sharp({
      create: {
        width: 12,
        height: 8,
        channels: 3,
        background: { r: 22, g: 163, b: 74 },
      },
    })
      .png()
      .toBuffer();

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
    mockedStagingBuffer = null;
    revalidationCalls.length = 0;
    uploadedPublicObjects.length = 0;
    deletedStorageObjects.length = 0;
  });

  describe('Authentication, RBAC & Cache-Control', () => {
    it('returns 401 UNAUTHORIZED with Cache-Control: no-store when unauthenticated', async () => {
      const endpoints = [
        { method: 'PUT' as const, url: '/api/v1/admin/event-config', payload: {} },
        { method: 'POST' as const, url: '/api/v1/admin/winners', payload: {} },
        { method: 'POST' as const, url: '/api/v1/admin/announcements', payload: {} },
        { method: 'GET' as const, url: '/api/v1/admin/audit-logs' },
      ];

      for (const ep of endpoints) {
        const res = await app.inject(ep);
        expect(res.statusCode).toBe(401);
        expect(res.headers['cache-control']).toBe('no-store');
        expect(res.json().error.code).toBe('UNAUTHORIZED');
      }
    });

    it('rejects CAPTAIN and SCORER with 403 FORBIDDEN on all admin routes', async () => {
      for (const authHeader of [captainAuth, scorerAuth]) {
        const configRes = await app.inject({
          method: 'PUT',
          url: '/api/v1/admin/event-config',
          headers: { authorization: authHeader },
          payload: { heroBadgeText: 'Hacked' },
        });
        expect(configRes.statusCode).toBe(403);
        expect(configRes.headers['cache-control']).toBe('no-store');
        expect(configRes.json().error.code).toBe('FORBIDDEN');

        const annRes = await app.inject({
          method: 'POST',
          url: '/api/v1/admin/announcements',
          headers: { authorization: authHeader },
          payload: { title: 'Test', body: 'Body' },
        });
        expect(annRes.statusCode).toBe(403);
        expect(annRes.json().error.code).toBe('FORBIDDEN');
      }
    });

    it('allows REVIEWER on announcements CRUD but rejects REVIEWER on all other admin routes', async () => {
      const deniedEndpoints = [
        { method: 'PUT' as const, url: '/api/v1/admin/event-config', payload: { heroBadgeText: 'X' } },
        { method: 'POST' as const, url: '/api/v1/admin/winners', payload: {} },
        { method: 'POST' as const, url: '/api/v1/admin/partners', payload: {} },
        {
          method: 'POST' as const,
          url: '/api/v1/admin/media/presign',
          payload: { contentType: 'image/png', contentLength: 1024 },
        },
        { method: 'PATCH' as const, url: `/api/v1/admin/stats/${STAT_ID}`, payload: { manualValue: 99 } },
        { method: 'PATCH' as const, url: `/api/v1/admin/users/${CAPTAIN_ID}/role`, payload: { role: 'SCORER' } },
        {
          method: 'PATCH' as const,
          url: `/api/v1/admin/users/${CAPTAIN_ID}/partner`,
          payload: { isPartner: true },
        },
        { method: 'GET' as const, url: '/api/v1/admin/audit-logs' },
      ];

      for (const ep of deniedEndpoints) {
        const res = await app.inject({
          ...ep,
          headers: { authorization: reviewerAuth },
        });
        expect(res.statusCode).toBe(403);
        expect(res.headers['cache-control']).toBe('no-store');
      }

      const createAnn = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/announcements',
        headers: { authorization: reviewerAuth },
        payload: {
          title: 'Weather Update',
          body: 'Matches start at 8:30 AM.',
          severity: 'WARNING',
          targetAudience: 'PUBLIC',
          isPinned: true,
        },
      });
      expect(createAnn.statusCode).toBe(201);
      expect(createAnn.headers['cache-control']).toBe('no-store');
      const annId = createAnn.json().data.id as string;

      const patchAnn = await app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/announcements/${annId}`,
        headers: { authorization: reviewerAuth },
        payload: { severity: 'URGENT' },
      });
      expect(patchAnn.statusCode).toBe(200);
      expect(patchAnn.json().data.severity).toBe('URGENT');

      const delAnn = await app.inject({
        method: 'DELETE',
        url: `/api/v1/admin/announcements/${annId}`,
        headers: { authorization: reviewerAuth },
      });
      expect(delAnn.statusCode).toBe(204);
      expect(delAnn.headers['cache-control']).toBe('no-store');
      expect(store.auditLogs.map((a) => a.action)).toEqual([
        'ANNOUNCEMENT_CREATED',
        'ANNOUNCEMENT_UPDATED',
        'ANNOUNCEMENT_DELETED',
      ]);
      expect(revalidationCalls).toEqual([
        ['landing', 'announcements'],
        ['landing', 'announcements'],
        ['landing', 'announcements'],
      ]);
    });
  });

  describe('Event Config, Winners, Partners & Stats CRUD', () => {
    it('updates active event-config, writes CONFIG_UPDATED audit log with before/after, and triggers revalidation', async () => {
      const res = await app.inject({
        method: 'PUT',
        url: '/api/v1/admin/event-config',
        headers: { authorization: adminAuth },
        payload: {
          eventStartAt: '2026-12-20T08:00:00+05:30',
          heroBadgeText: 'December 20, 2026',
          isPreviewMode: false,
          partnerSectionLabel: 'Our 2026 partners',
          partnerDisplayYear: 2026,
        },
      });

      expect(res.statusCode).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.json().data).toMatchObject({
        id: EVENT_CONFIG_ID,
        heroBadgeText: 'December 20, 2026',
        isPreviewMode: false,
        partnerDisplayYear: 2026,
      });

      expect(revalidationCalls).toEqual([['landing', 'event-config']]);
      expect(store.auditLogs).toHaveLength(1);
      expect(store.auditLogs[0]).toMatchObject({
        actorUserId: ADMIN_ID,
        action: 'CONFIG_UPDATED',
        entityType: 'event_config',
        entityId: EVENT_CONFIG_ID,
      });
      expect(store.auditLogs[0]!.beforeState).toMatchObject({
        heroBadgeText: 'Date announcing soon',
        isPreviewMode: true,
      });
      expect(typeof store.auditLogs[0]!.beforeState!.updatedAt).toBe('string');
      expect(store.auditLogs[0]!.afterState).toMatchObject({
        heroBadgeText: 'December 20, 2026',
        isPreviewMode: false,
      });
      expect(typeof store.auditLogs[0]!.afterState!.eventStartAt).toBe('string');
      expect(typeof store.auditLogs[0]!.afterState!.updatedAt).toBe('string');
    });

    it('performs full CRUD on winners with audit logs and revalidation', async () => {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/winners',
        headers: { authorization: adminAuth },
        payload: {
          editionYear: 2025,
          division: 'MENS',
          title: "2025 men's champions",
          teamName: 'WSO2 Strikers',
          runnerUpTeamName: 'IFS Titans',
          imageUrl: 'https://cdn.fitsixes.lk/winners/2025-men.webp',
          sortOrder: 1,
        },
      });
      expect(createRes.statusCode).toBe(201);
      const winnerId = createRes.json().data.id as string;

      const patchRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/winners/${winnerId}`,
        headers: { authorization: adminAuth },
        payload: { teamName: 'WSO2 XI' },
      });
      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json().data.teamName).toBe('WSO2 XI');

      const deleteRes = await app.inject({
        method: 'DELETE',
        url: `/api/v1/admin/winners/${winnerId}`,
        headers: { authorization: adminAuth },
      });
      expect(deleteRes.statusCode).toBe(204);

      const missingRes = await app.inject({
        method: 'DELETE',
        url: `/api/v1/admin/winners/${winnerId}`,
        headers: { authorization: adminAuth },
      });
      expect(missingRes.statusCode).toBe(404);

      expect(store.auditLogs.map((l) => l.action)).toEqual([
        'WINNER_CREATED',
        'WINNER_UPDATED',
        'WINNER_DELETED',
      ]);
      expect(revalidationCalls).toEqual([
        ['landing', 'winners'],
        ['landing', 'winners'],
        ['landing', 'winners'],
      ]);
    });

    it('performs full CRUD on partners and updates site stats', async () => {
      const createPartnerRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/partners',
        headers: { authorization: adminAuth },
        payload: {
          editionYear: 2026,
          name: 'Sysco LABS',
          tier: 'PLATINUM',
          logoUrl: 'https://cdn.fitsixes.lk/partners/sysco.webp',
          websiteUrl: 'https://syscolabs.lk',
          darkBackground: true,
          sortOrder: 1,
        },
      });
      expect(createPartnerRes.statusCode).toBe(201);
      const partnerId = createPartnerRes.json().data.id as string;

      const patchPartnerRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/partners/${partnerId}`,
        headers: { authorization: adminAuth },
        payload: { tier: 'GOLD' },
      });
      expect(patchPartnerRes.statusCode).toBe(200);
      expect(patchPartnerRes.json().data.tier).toBe('GOLD');

      const delPartnerRes = await app.inject({
        method: 'DELETE',
        url: `/api/v1/admin/partners/${partnerId}`,
        headers: { authorization: adminAuth },
      });
      expect(delPartnerRes.statusCode).toBe(204);

      const statRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/stats/${STAT_ID}`,
        headers: { authorization: adminAuth },
        payload: { manualValue: 1250, label: 'Undergraduates & Alumni' },
      });
      expect(statRes.statusCode).toBe(200);
      expect(statRes.json().data).toMatchObject({
        id: STAT_ID,
        manualValue: 1250,
        label: 'Undergraduates & Alumni',
      });

      expect(store.auditLogs.map((l) => l.action)).toEqual([
        'PARTNER_CREATED',
        'PARTNER_UPDATED',
        'PARTNER_DELETED',
        'STAT_UPDATED',
      ]);
      expect(revalidationCalls).toEqual([
        ['landing', 'partners'],
        ['landing', 'partners'],
        ['landing', 'partners'],
        ['landing', 'stats'],
      ]);
    });
  });

  describe('Media Presign, Staging & Multipart Uploads', () => {
    it('issues presigned R2 staging URLs and rejects oversized presign requests', async () => {
      const okRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/media/presign',
        headers: { authorization: adminAuth },
        payload: {
          contentType: 'image/png',
          contentLength: 2_500_000,
        },
      });

      expect(okRes.statusCode).toBe(200);
      expect(okRes.headers['cache-control']).toBe('no-store');
      expect(okRes.json().data).toMatchObject({
        uploadUrl: 'https://r2.example.com/presigned-put',
        key: 'staging/media/mock-staging-key.png',
        bucket: 'fit-sixes-private',
        contentType: 'image/png',
      });

      const tooLargeRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/media/presign',
        headers: { authorization: adminAuth },
        payload: {
          contentType: 'image/png',
          contentLength: 15_000_000,
        },
      });
      expect(tooLargeRes.statusCode).toBe(413);
      expect(tooLargeRes.json().error.code).toBe('PAYLOAD_TOO_LARGE');
    });

    it('processes staged R2 upload into .webp public asset, deletes staging object, and supports PATCH/DELETE', async () => {
      const createRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/media',
        headers: { authorization: adminAuth },
        payload: {
          stagingKey: 'staging/media/mock-staging-key.png',
          editionYear: 2026,
          altText: 'Opening ceremony action shot',
          galleryColumn: 1,
          galleryOrder: 1,
          showInRing: true,
          ringOrder: 1,
        },
      });

      expect(createRes.statusCode).toBe(201);
      const asset = createRes.json().data;
      expect(asset.imageUrl).toMatch(/^https:\/\/cdn\.fitsixes\.lk\/media\/2026\/.+\.webp$/);
      expect(asset.width).toBe(12);
      expect(asset.height).toBe(8);
      expect(uploadedPublicObjects[0]?.contentType).toBe('image/webp');
      expect(deletedStorageObjects).toEqual([
        { bucket: 'fit-sixes-private', key: 'staging/media/mock-staging-key.png' },
      ]);

      const patchRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/media/${asset.id}`,
        headers: { authorization: adminAuth },
        payload: { altText: 'Updated ceremony shot', showInRing: false, ringOrder: null },
      });
      expect(patchRes.statusCode).toBe(200);
      expect(patchRes.json().data.altText).toBe('Updated ceremony shot');

      const delRes = await app.inject({
        method: 'DELETE',
        url: `/api/v1/admin/media/${asset.id}`,
        headers: { authorization: adminAuth },
      });
      expect(delRes.statusCode).toBe(204);
      expect(store.auditLogs.map((l) => l.action)).toEqual([
        'MEDIA_CREATED',
        'MEDIA_UPDATED',
        'MEDIA_DELETED',
      ]);
      expect(revalidationCalls).toEqual([
        ['landing', 'media'],
        ['landing', 'media'],
        ['landing', 'media'],
      ]);
    });

    it('rejects non-staging keys on POST /admin/media', async () => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/media',
        headers: { authorization: adminAuth },
        payload: {
          stagingKey: 'slips/private-slip.png',
          editionYear: 2026,
          altText: 'Attempted traversal',
          galleryColumn: 1,
        },
      });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    });

    it('processes <4 MB multipart image upload into .webp public asset', async () => {
      const { payload, contentType } = buildMultipartPayload(
        {
          editionYear: '2026',
          altText: 'Multipart uploaded photo',
          galleryColumn: '2',
          galleryOrder: '3',
          showInRing: 'false',
          isPublished: 'true',
        },
        samplePngBuffer,
      );

      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/media',
        headers: {
          authorization: adminAuth,
          'content-type': contentType,
        },
        payload,
      });

      expect(res.statusCode).toBe(201);
      const asset = res.json().data;
      expect(asset.imageUrl).toMatch(/^https:\/\/cdn\.fitsixes\.lk\/media\/2026\/.+\.webp$/);
      expect(asset.showInRing).toBe(false);
      expect(asset.galleryColumn).toBe(2);
      expect(asset.width).toBe(12);
      expect(asset.height).toBe(8);
      expect(deletedStorageObjects).toHaveLength(0);
      expect(store.auditLogs[0]?.action).toBe('MEDIA_CREATED');
      expect(revalidationCalls).toEqual([['landing', 'media']]);
    });
  });

  describe('User Role Governance & Audit Logs', () => {
    it('marks an account as a partner and writes an audit log', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/users/${CAPTAIN_ID}/partner`,
        headers: { authorization: adminAuth },
        payload: { isPartner: true },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json().data).toMatchObject({ id: CAPTAIN_ID, isPartner: true });
      expect(store.auditLogs[0]?.action).toBe('USER_PARTNER_CHANGED');
    });

    it('updates user role, revokes all active sessions for target user, and writes USER_ROLE_CHANGED audit log', async () => {
      const res = await app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/users/${CAPTAIN_ID}/role`,
        headers: { authorization: adminAuth },
        payload: { role: 'REVIEWER' },
      });

      expect(res.statusCode).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.json().data).toMatchObject({
        id: CAPTAIN_ID,
        role: 'REVIEWER',
      });
      expect(res.json().data.passwordHash).toBeUndefined();

      // Target user's active sessions must all be revoked; other users' sessions stay active.
      const captainSessions = store.sessions.filter((s) => s.userId === CAPTAIN_ID);
      expect(captainSessions).toHaveLength(2);
      expect(captainSessions.every((s) => s.revokedAt !== null)).toBe(true);

      const reviewerSession = store.sessions.find((s) => s.userId === REVIEWER_ID);
      expect(reviewerSession?.revokedAt).toBeNull();

      expect(store.auditLogs).toHaveLength(1);
      expect(store.auditLogs[0]).toMatchObject({
        actorUserId: ADMIN_ID,
        action: 'USER_ROLE_CHANGED',
        entityType: 'user',
        entityId: CAPTAIN_ID,
        beforeState: { role: 'CAPTAIN' },
        afterState: { role: 'REVIEWER' },
      });
    });

    it('paginates and filters GET /api/v1/admin/audit-logs by actorId, entityType, and action', async () => {
      // Generate multiple audit log entries across different actors, entities, and actions
      await app.inject({
        method: 'POST',
        url: '/api/v1/admin/winners',
        headers: { authorization: adminAuth },
        payload: {
          editionYear: 2025,
          division: 'MENS',
          title: 'Title 1',
          teamName: 'Team A',
          imageUrl: 'https://cdn.fitsixes.lk/1.webp',
        },
      });
      await app.inject({
        method: 'POST',
        url: '/api/v1/admin/partners',
        headers: { authorization: adminAuth },
        payload: {
          editionYear: 2026,
          name: 'Partner A',
          tier: 'GOLD',
          logoUrl: 'https://cdn.fitsixes.lk/p.webp',
        },
      });
      await app.inject({
        method: 'POST',
        url: '/api/v1/admin/announcements',
        headers: { authorization: reviewerAuth },
        payload: {
          title: 'Notice 1',
          body: 'Announcement body',
        },
      });

      const page1Res = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/audit-logs?page=1&limit=2',
        headers: { authorization: adminAuth },
      });
      expect(page1Res.statusCode).toBe(200);
      expect(page1Res.headers['cache-control']).toBe('no-store');
      expect(page1Res.json().data).toHaveLength(2);
      expect(page1Res.json().pagination).toEqual({
        page: 1,
        limit: 2,
        total: 3,
        totalPages: 2,
      });

      const filteredRes = await app.inject({
        method: 'GET',
        url: `/api/v1/admin/audit-logs?actorId=${REVIEWER_ID}&entityType=announcement&action=ANNOUNCEMENT_CREATED`,
        headers: { authorization: adminAuth },
      });
      expect(filteredRes.statusCode).toBe(200);
      expect(filteredRes.json().data).toHaveLength(1);
      expect(filteredRes.json().data[0]).toMatchObject({
        actorUserId: REVIEWER_ID,
        entityType: 'announcement',
        action: 'ANNOUNCEMENT_CREATED',
      });
      expect(filteredRes.json().pagination.total).toBe(1);
    });
  });

  describe('Admin Read/List Endpoints & RBAC', () => {
    it('enforces RBAC across all 7 new GET endpoints (REVIEWER allowed on announcements only)', async () => {
      const adminOnlyGetUrls = [
        '/api/v1/admin/event-config',
        '/api/v1/admin/winners',
        '/api/v1/admin/partners',
        '/api/v1/admin/media',
        '/api/v1/admin/stats',
        '/api/v1/admin/users',
      ];

      for (const url of [...adminOnlyGetUrls, '/api/v1/admin/announcements']) {
        const unauthRes = await app.inject({ method: 'GET', url });
        expect(unauthRes.statusCode).toBe(401);
        expect(unauthRes.headers['cache-control']).toBe('no-store');

        for (const authHeader of [captainAuth, scorerAuth]) {
          const forbiddenRes = await app.inject({
            method: 'GET',
            url,
            headers: { authorization: authHeader },
          });
          expect(forbiddenRes.statusCode).toBe(403);
          expect(forbiddenRes.headers['cache-control']).toBe('no-store');
        }
      }

      for (const url of adminOnlyGetUrls) {
        const revDenied = await app.inject({
          method: 'GET',
          url,
          headers: { authorization: reviewerAuth },
        });
        expect(revDenied.statusCode).toBe(403);
        expect(revDenied.headers['cache-control']).toBe('no-store');
      }

      const revAnnouncements = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/announcements',
        headers: { authorization: reviewerAuth },
      });
      expect(revAnnouncements.statusCode).toBe(200);
      expect(revAnnouncements.headers['cache-control']).toBe('no-store');
    });

    it('returns active event configuration from GET /api/v1/admin/event-config', async () => {
      const res = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/event-config',
        headers: { authorization: adminAuth },
      });

      expect(res.statusCode).toBe(200);
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.json().data).toMatchObject({
        id: EVENT_CONFIG_ID,
        editionYear: 2026,
        eventName: 'FIT Sixes 2K26',
        howToRegisterMd: '## Steps',
        updatedBy: ADMIN_ID,
        divisionsConfig: sampleDivisionsConfig,
      });
    });

    it('lists, filters, sorts, and paginates winners, partners, media, stats, and announcements', async () => {
      const now = new Date('2026-11-10T10:00:00.000Z');
      store.winners.push(
        {
          id: randomUUID(),
          editionYear: 2024,
          division: 'MENS',
          title: "2024 Men's Champions",
          teamName: 'Alpha',
          runnerUpTeamName: 'Beta',
          imageUrl: '/images/2024-men-s-champions.webp',
          sortOrder: 2,
          isPublished: true,
          createdAt: now,
        },
        {
          id: randomUUID(),
          editionYear: 2025,
          division: 'WOMENS',
          title: "2025 Women's Champions",
          teamName: 'Gamma',
          runnerUpTeamName: null,
          imageUrl: '/images/2024-women-s-champions.webp',
          sortOrder: 1,
          isPublished: false,
          createdAt: now,
        },
      );

      store.partners.push(
        {
          id: randomUUID(),
          editionYear: 2025,
          name: 'Evonsys',
          tier: 'GOLD',
          logoUrl: '/images/evonsys.webp',
          websiteUrl: null,
          darkBackground: true,
          sortOrder: 2,
          isPublished: true,
          createdAt: now,
        },
        {
          id: randomUUID(),
          editionYear: 2026,
          name: 'Creative Software',
          tier: 'PLATINUM',
          logoUrl: '/images/creative-software.webp',
          websiteUrl: 'https://creativesoftware.com',
          darkBackground: false,
          sortOrder: 1,
          isPublished: false,
          createdAt: now,
        },
      );

      store.mediaAssets.push(
        {
          id: randomUUID(),
          editionYear: 2025,
          imageUrl: '/images/gallery-1.webp',
          altText: 'Gallery 1',
          caption: null,
          galleryColumn: 1,
          galleryOrder: 2,
          showInRing: true,
          ringOrder: 1,
          width: 800,
          height: 600,
          isPublished: true,
          createdAt: now,
        },
        {
          id: randomUUID(),
          editionYear: 2026,
          imageUrl: '/images/gallery-2.webp',
          altText: 'Gallery 2',
          caption: 'Draft caption',
          galleryColumn: 2,
          galleryOrder: 1,
          showInRing: false,
          ringOrder: null,
          width: 800,
          height: 600,
          isPublished: false,
          createdAt: now,
        },
      );

      store.siteStats.push({
        id: randomUUID(),
        key: 'matches',
        label: 'Matches',
        manualValue: 64,
        suffix: '+',
        backgroundImageUrl: '/images/matches.webp',
        mode: 'AUTO_COMPUTED',
        computedSource: 'MATCHES',
        sortOrder: 0,
        isPublished: false,
      });

      store.announcements.push(
        {
          id: randomUUID(),
          title: 'Unpublished Draft',
          body: 'Not yet live',
          severity: 'INFO',
          targetAudience: 'CAPTAINS',
          isPinned: false,
          publishedAt: null,
          expiresAt: null,
          createdBy: ADMIN_ID,
          createdAt: new Date('2026-11-01T10:00:00.000Z'),
        },
        {
          id: randomUUID(),
          title: 'Expired Urgent',
          body: 'Already expired',
          severity: 'URGENT',
          targetAudience: 'PUBLIC',
          isPinned: true,
          publishedAt: new Date('2026-10-01T10:00:00.000Z'),
          expiresAt: new Date('2026-10-15T10:00:00.000Z'),
          createdBy: REVIEWER_ID,
          createdAt: new Date('2026-10-01T10:00:00.000Z'),
        },
      );

      // Winners
      const winnersAll = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/winners?sort=sortOrder:asc',
        headers: { authorization: adminAuth },
      });
      expect(winnersAll.statusCode).toBe(200);
      expect(winnersAll.json().data.map((w: Winner) => w.teamName)).toEqual(['Gamma', 'Alpha']);
      expect(winnersAll.json().pagination.total).toBe(2);

      const winnersFiltered = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/winners?year=2024&division=MENS&isPublished=true',
        headers: { authorization: adminAuth },
      });
      expect(winnersFiltered.statusCode).toBe(200);
      expect(winnersFiltered.json().data).toHaveLength(1);
      expect(winnersFiltered.json().data[0].teamName).toBe('Alpha');

      // Partners
      const partnersRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/partners?tier=GOLD&isPublished=true',
        headers: { authorization: adminAuth },
      });
      expect(partnersRes.statusCode).toBe(200);
      expect(partnersRes.json().data).toHaveLength(1);
      expect(partnersRes.json().data[0].name).toBe('Evonsys');

      // Media
      const mediaRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/media?galleryColumn=2&showInRing=false&isPublished=false',
        headers: { authorization: adminAuth },
      });
      expect(mediaRes.statusCode).toBe(200);
      expect(mediaRes.json().data).toHaveLength(1);
      expect(mediaRes.json().data[0].altText).toBe('Gallery 2');

      // Stats (ordered by sortOrder asc, includes unpublished)
      const statsRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/stats',
        headers: { authorization: adminAuth },
      });
      expect(statsRes.statusCode).toBe(200);
      expect(statsRes.json().data.map((s: SiteStat) => s.key)).toEqual([
        'matches',
        'undergraduates',
      ]);
      expect(statsRes.json().data[0]).toMatchObject({
        isPublished: false,
        mode: 'AUTO_COMPUTED',
        computedSource: 'MATCHES',
      });

      // Announcements (includes unpublished and expired)
      const annAll = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/announcements?page=1&limit=10',
        headers: { authorization: reviewerAuth },
      });
      expect(annAll.statusCode).toBe(200);
      expect(annAll.json().data).toHaveLength(2);

      const annFiltered = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/announcements?targetAudience=PUBLIC&severity=URGENT',
        headers: { authorization: adminAuth },
      });
      expect(annFiltered.statusCode).toBe(200);
      expect(annFiltered.json().data).toHaveLength(1);
      expect(annFiltered.json().data[0].title).toBe('Expired Urgent');
    });

    it('lists, filters, searches, and paginates users without ever leaking passwordHash', async () => {
      const inactiveUser: User = {
        id: randomUUID(),
        email: 'inactive.captain@wso2.com',
        passwordHash: 'super-secret-argon2-hash',
        fullName: 'Inactive WSO2 Captain',
        phone: '+94770000099',
        organizationType: 'INDUSTRY',
        organizationName: 'WSO2 Lanka',
        isPartner: false,
        role: 'CAPTAIN',
        emailVerifiedAt: null,
        isActive: false,
        lastLoginAt: null,
        createdAt: new Date('2026-11-05T10:00:00.000Z'),
        updatedAt: new Date('2026-11-05T10:00:00.000Z'),
      };
      store.users.push(inactiveUser);

      const allRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/users?page=1&limit=2&sort=email:asc',
        headers: { authorization: adminAuth },
      });
      expect(allRes.statusCode).toBe(200);
      expect(allRes.json().data).toHaveLength(2);
      expect(allRes.json().pagination).toEqual({
        page: 1,
        limit: 2,
        total: 5,
        totalPages: 3,
      });
      for (const user of allRes.json().data as Array<Record<string, unknown>>) {
        expect('passwordHash' in user).toBe(false);
        expect(user.passwordHash).toBeUndefined();
      }

      const searchRes = await app.inject({
        method: 'GET',
        url: '/api/v1/admin/users?role=CAPTAIN&isActive=false&search=wso2',
        headers: { authorization: adminAuth },
      });
      expect(searchRes.statusCode).toBe(200);
      expect(searchRes.json().data).toHaveLength(1);
      expect(searchRes.json().data[0]).toMatchObject({
        id: inactiveUser.id,
        email: 'inactive.captain@wso2.com',
        organizationName: 'WSO2 Lanka',
        isActive: false,
      });
      expect('passwordHash' in searchRes.json().data[0]).toBe(false);
    });
  });

  describe('General CMS Asset Uploads & Flexible Asset URLs', () => {
    it('presigns and finalizes staged CMS assets without creating media_assets rows', async () => {
      const presignRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/uploads/presign',
        headers: { authorization: adminAuth },
        payload: {
          contentType: 'image/png',
          contentLength: 1_500_000,
          folder: 'winners',
        },
      });
      expect(presignRes.statusCode).toBe(200);
      expect(presignRes.headers['cache-control']).toBe('no-store');
      expect(presignRes.json().data).toMatchObject({
        uploadUrl: 'https://r2.example.com/presigned-put',
        stagingKey: 'staging/winners/mock-staging-key.png',
        folder: 'winners',
      });

      const tooLarge = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/uploads/presign',
        headers: { authorization: adminAuth },
        payload: {
          contentType: 'image/png',
          contentLength: 11_000_000,
          folder: 'stats',
        },
      });
      expect(tooLarge.statusCode).toBe(413);

      const svgDisallowedForWinners = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/uploads/presign',
        headers: { authorization: adminAuth },
        payload: {
          contentType: 'image/svg+xml',
          contentLength: 1024,
          folder: 'winners',
        },
      });
      expect(svgDisallowedForWinners.statusCode).toBe(400);

      const finalizeRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/uploads/finalize',
        headers: { authorization: adminAuth },
        payload: {
          stagingKey: presignRes.json().data.stagingKey,
          folder: 'winners',
        },
      });
      expect(finalizeRes.statusCode).toBe(201);
      expect(finalizeRes.json().data).toMatchObject({
        width: 12,
        height: 8,
        contentType: 'image/webp',
      });
      expect(finalizeRes.json().data.url).toMatch(
        /^https:\/\/cdn\.fitsixes\.lk\/winners\/.+\.webp$/,
      );
      expect(deletedStorageObjects).toEqual([
        { bucket: 'fit-sixes-private', key: 'staging/winners/mock-staging-key.png' },
      ]);
      expect(store.mediaAssets).toHaveLength(0);
      expect(revalidationCalls).toHaveLength(0);

      const badStagingRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/uploads/finalize',
        headers: { authorization: adminAuth },
        payload: {
          stagingKey: 'slips/private.png',
          folder: 'winners',
        },
      });
      expect(badStagingRes.statusCode).toBe(400);
    });

    it('allows sanitized SVG uploads for partners only and supports multipart uploads on /uploads/finalize', async () => {
      const dirtySvg = Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><script>alert(1)</script><rect width="40" height="20" onload="evil()"/></svg>',
        'utf8',
      );
      mockedStagingBuffer = dirtySvg;

      const presignSvg = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/uploads/presign',
        headers: { authorization: adminAuth },
        payload: {
          contentType: 'image/svg+xml',
          contentLength: dirtySvg.length,
          folder: 'partners',
        },
      });
      expect(presignSvg.statusCode).toBe(200);

      const finalizePartnerSvg = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/uploads/finalize',
        headers: { authorization: adminAuth },
        payload: {
          stagingKey: presignSvg.json().data.stagingKey,
          folder: 'partners',
        },
      });
      expect(finalizePartnerSvg.statusCode).toBe(201);
      expect(finalizePartnerSvg.json().data.contentType).toBe('image/svg+xml');
      expect(finalizePartnerSvg.json().data.url).toMatch(
        /^https:\/\/cdn\.fitsixes\.lk\/partners\/.+\.svg$/,
      );

      const finalizeWinnerSvg = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/uploads/finalize',
        headers: { authorization: adminAuth },
        payload: {
          stagingKey: presignSvg.json().data.stagingKey,
          folder: 'winners',
        },
      });
      expect(finalizeWinnerSvg.statusCode).toBe(400);

      // Multipart upload (<4 MB)
      const { payload, contentType } = buildMultipartPayload(
        { folder: 'stats' },
        samplePngBuffer,
      );
      const multipartRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/uploads/finalize',
        headers: {
          authorization: adminAuth,
          'content-type': contentType,
        },
        payload,
      });
      expect(multipartRes.statusCode).toBe(201);
      expect(multipartRes.json().data).toMatchObject({
        width: 12,
        height: 8,
        contentType: 'image/webp',
      });
      expect(multipartRes.json().data.url).toMatch(
        /^https:\/\/cdn\.fitsixes\.lk\/stats\/.+\.webp$/,
      );
      expect(store.mediaAssets).toHaveLength(0);
    });

    it('accepts safe /images/... paths and rejects unsafe schemes/traversal in CMS asset URLs', async () => {
      const winnerRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/winners',
        headers: { authorization: adminAuth },
        payload: {
          editionYear: 2024,
          division: 'MENS',
          title: "2024 men's champions",
          teamName: 'Sysco LABS',
          imageUrl: '/images/2024-men-s-champions.webp',
        },
      });
      expect(winnerRes.statusCode).toBe(201);
      expect(winnerRes.json().data.imageUrl).toBe('/images/2024-men-s-champions.webp');

      const partnerRes = await app.inject({
        method: 'POST',
        url: '/api/v1/admin/partners',
        headers: { authorization: adminAuth },
        payload: {
          editionYear: 2025,
          name: 'Evonsys',
          tier: 'GOLD',
          logoUrl: '/images/evonsys.webp',
        },
      });
      expect(partnerRes.statusCode).toBe(201);
      expect(partnerRes.json().data.logoUrl).toBe('/images/evonsys.webp');

      const statRes = await app.inject({
        method: 'PATCH',
        url: `/api/v1/admin/stats/${STAT_ID}`,
        headers: { authorization: adminAuth },
        payload: {
          backgroundImageUrl: '/images/a-team-walking-onto-the-ground.webp',
        },
      });
      expect(statRes.statusCode).toBe(200);
      expect(statRes.json().data.backgroundImageUrl).toBe(
        '/images/a-team-walking-onto-the-ground.webp',
      );

      const unsafeUrls = [
        '/images/../etc/passwd',
        '//evil.example.com/images/hack.webp',
        'javascript:alert(1)',
        'data:image/png;base64,iVBORw0KGgo=',
        '/other/image.webp',
      ];
      for (const badUrl of unsafeUrls) {
        const badWinner = await app.inject({
          method: 'POST',
          url: '/api/v1/admin/winners',
          headers: { authorization: adminAuth },
          payload: {
            editionYear: 2024,
            division: 'MENS',
            title: 'Bad URL',
            teamName: 'Bad Team',
            imageUrl: badUrl,
          },
        });
        expect(badWinner.statusCode).toBe(400);

        const badPartner = await app.inject({
          method: 'POST',
          url: '/api/v1/admin/partners',
          headers: { authorization: adminAuth },
          payload: {
            editionYear: 2025,
            name: 'Bad Partner',
            tier: 'GOLD',
            logoUrl: badUrl,
          },
        });
        expect(badPartner.statusCode).toBe(400);

        const badStat = await app.inject({
          method: 'PATCH',
          url: `/api/v1/admin/stats/${STAT_ID}`,
          headers: { authorization: adminAuth },
          payload: { backgroundImageUrl: badUrl },
        });
        expect(badStat.statusCode).toBe(400);
      }
    });
  });
});
