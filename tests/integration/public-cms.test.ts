import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  announcements,
  eventConfigs,
  mediaAssets,
  partners,
  siteStats,
  teams,
  winners,
  type Announcement,
  type DivisionsConfig,
  type EventConfig,
  type MediaAsset,
  type Partner,
  type SiteStat,
  type Winner,
} from '../../src/db/schema/index.js';

interface QueryLogEntry {
  table: unknown;
  isCount: boolean;
  limit?: number;
  offset?: number;
}

interface MockTeamRow {
  division: 'MENS_INDUSTRY' | 'WOMENS_INDUSTRY' | 'MENS_UNIVERSITY' | 'WOMENS_UNIVERSITY';
  status: string;
}

interface MockTableState {
  eventConfigs: EventConfig[];
  teams?: MockTeamRow[];
  siteStats: SiteStat[];
  mediaAssets: MediaAsset[];
  winners: Winner[];
  winnersTotal?: number;
  partners: Partner[];
  announcements: Announcement[];
}

const queryLog: QueryLogEntry[] = [];
let mockState: MockTableState;

function getRowsForTable(table: unknown): unknown[] {
  if (table === eventConfigs) return mockState.eventConfigs;
  if (table === siteStats) return mockState.siteStats;
  if (table === mediaAssets) return mockState.mediaAssets;
  if (table === winners) return mockState.winners;
  if (table === partners) return mockState.partners;
  if (table === announcements) return mockState.announcements;
  if (table === teams) return mockState.teams ?? [];
  return [];
}

const dialect = new PgDialect();

function filterAnnouncementsByWhere(rows: Announcement[], whereCondition?: SQL): Announcement[] {
  if (!whereCondition) {
    return rows;
  }

  const { sql: querySql, params } = dialect.sqlToQuery(whereCondition);
  const nowParam = params[0] instanceof Date ? params[0] : new Date();

  const eqMatch = querySql.match(/"target_audience"\s*=\s*\$(\d+)/i);
  const inMatch = querySql.match(/"target_audience"\s+in\s*\(([^)]+)\)/i);

  let allowedAudiences: unknown[] | null = null;
  if (eqMatch?.[1]) {
    allowedAudiences = [params[Number(eqMatch[1]) - 1]];
  } else if (inMatch?.[1]) {
    allowedAudiences = [...inMatch[1].matchAll(/\$(\d+)/g)].map(
      (match) => params[Number(match[1]) - 1],
    );
  }

  return rows
    .filter((row) => {
      if (!row.publishedAt || row.publishedAt.getTime() > nowParam.getTime()) {
        return false;
      }
      if (row.expiresAt && row.expiresAt.getTime() <= nowParam.getTime()) {
        return false;
      }
      if (allowedAudiences && !allowedAudiences.includes(row.targetAudience)) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (a.isPinned !== b.isPinned) {
        return a.isPinned ? -1 : 1;
      }
      const pubDiff = (b.publishedAt?.getTime() ?? 0) - (a.publishedAt?.getTime() ?? 0);
      if (pubDiff !== 0) {
        return pubDiff;
      }
      return b.createdAt.getTime() - a.createdAt.getTime();
    });
}

function createQueryChain(isCount: boolean) {
  let targetTable: unknown;
  let whereCondition: SQL | undefined;
  let limitValue: number | undefined;
  let offsetValue: number | undefined;

  const execute = async () => {
    queryLog.push({
      table: targetTable,
      isCount,
      limit: limitValue,
      offset: offsetValue,
    });

    const rawRows = getRowsForTable(targetTable);
    const rows =
      targetTable === announcements
        ? filterAnnouncementsByWhere(rawRows as Announcement[], whereCondition)
        : rawRows;

    if (isCount) {
      const total =
        targetTable === winners && mockState.winnersTotal !== undefined
          ? mockState.winnersTotal
          : rows.length;
      return [{ count: total }];
    }

    const start = offsetValue ?? 0;
    const end = limitValue !== undefined ? start + limitValue : undefined;
    return rows.slice(start, end);
  };

  const chain: Record<string, unknown> = {
    from(table: unknown) {
      targetTable = table;
      return chain;
    },
    where(condition: unknown) {
      whereCondition = condition as SQL | undefined;
      return chain;
    },
    orderBy(..._columns: unknown[]) {
      return chain;
    },
    limit(value: number) {
      limitValue = value;
      return chain;
    },
    offset(value: number) {
      offsetValue = value;
      return chain;
    },
    then(onFulfilled: (value: unknown) => unknown, onRejected?: (reason: unknown) => unknown) {
      return execute().then(onFulfilled, onRejected);
    },
  };

  return chain;
}

vi.mock('../../src/db/index.js', () => ({
  db: {
    select: (fields?: Record<string, unknown>) => createQueryChain(Boolean(fields && 'count' in fields)),
    execute: vi.fn(),
  },
  withTransaction: vi.fn(),
  pingDatabase: vi.fn(),
}));

const { buildApp } = await import('../../src/app.js');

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

function createDefaultState(): MockTableState {
  const now = Date.now();
  return {
    eventConfigs: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        editionYear: 2026,
        eventName: 'FIT Sixes 2K26',
        eventStartAt: new Date('2026-12-20T08:00:00+05:30'),
        timezone: 'Asia/Colombo',
        heroBadgeText: 'Dec 20, 2026',
        isPreviewMode: false,
        previewNoticeText: 'Design preview, not the live site',
        registrationOpenAt: new Date(now - 60 * 60 * 1000),
        registrationCloseAt: new Date(now + 24 * 60 * 60 * 1000),
        squadLockAt: new Date(now + 48 * 60 * 60 * 1000),
        partnerSectionLabel: 'Our 2025 partners',
        partnerDisplayYear: 2025,
        venueName: 'University of Moratuwa Grounds',
        venueMapUrl: 'https://maps.example.com/uom',
        contactEmail: 'info@fitsixes.lk',
        contactPhone: '+94770000000',
        divisionsConfig: sampleDivisionsConfig,
        howToRegisterMd: '## Steps\n1. Sign up\n2. Upload slip',
        isActive: true,
        updatedBy: '99999999-9999-4999-8999-999999999999',
        updatedAt: new Date('2026-11-01T10:00:00.000Z'),
      },
    ],
    siteStats: [
      {
        id: '22222222-2222-4222-8222-222222222221',
        key: 'undergraduates',
        label: 'Undergraduates',
        manualValue: 1000,
        suffix: '+',
        backgroundImageUrl: '/images/stat-undergraduates.webp',
        mode: 'MANUAL',
        computedSource: 'PARTICIPANTS',
        sortOrder: 1,
        isPublished: true,
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        key: 'matches',
        label: 'Matches',
        manualValue: 50,
        suffix: '+',
        backgroundImageUrl: '/images/stat-matches.webp',
        mode: 'AUTO_COMPUTED',
        computedSource: 'MATCHES',
        sortOrder: 2,
        isPublished: true,
      },
    ],
    mediaAssets: [
      {
        id: '33333333-3333-4333-8333-333333333331',
        editionYear: 2025,
        imageUrl: '/images/gallery-1.webp',
        altText: 'Gallery 1',
        caption: 'Opening match',
        galleryColumn: 1,
        galleryOrder: 1,
        showInRing: true,
        ringOrder: 2,
        width: 900,
        height: 1200,
        isPublished: true,
        createdAt: new Date('2026-11-01T10:00:00.000Z'),
      },
      {
        id: '33333333-3333-4333-8333-333333333332',
        editionYear: 2025,
        imageUrl: '/images/gallery-2.webp',
        altText: 'Gallery 2',
        caption: null,
        galleryColumn: 2,
        galleryOrder: 1,
        showInRing: true,
        ringOrder: 1,
        width: 900,
        height: 1200,
        isPublished: true,
        createdAt: new Date('2026-11-01T10:01:00.000Z'),
      },
      {
        id: '33333333-3333-4333-8333-333333333333',
        editionYear: 2025,
        imageUrl: '/images/gallery-3.webp',
        altText: 'Gallery 3',
        caption: null,
        galleryColumn: 3,
        galleryOrder: 1,
        showInRing: false,
        ringOrder: null,
        width: 900,
        height: 1200,
        isPublished: true,
        createdAt: new Date('2026-11-01T10:02:00.000Z'),
      },
    ],
    winners: [
      {
        id: '44444444-4444-4444-8444-444444444441',
        editionYear: 2024,
        division: 'MENS',
        title: "2024 men's champions",
        teamName: 'Revocare Solutions',
        runnerUpTeamName: 'WSO2 Strikers',
        imageUrl: '/images/winner-2024-men.webp',
        sortOrder: 1,
        isPublished: true,
        createdAt: new Date('2026-11-01T10:00:00.000Z'),
      },
      {
        id: '44444444-4444-4444-8444-444444444442',
        editionYear: 2024,
        division: 'WOMENS',
        title: "2024 women's champions",
        teamName: 'UoM IT Batch 21',
        runnerUpTeamName: null,
        imageUrl: '/images/winner-2024-women.webp',
        sortOrder: 2,
        isPublished: true,
        createdAt: new Date('2026-11-01T10:01:00.000Z'),
      },
      {
        id: '44444444-4444-4444-8444-444444444443',
        editionYear: 2023,
        division: 'MENS',
        title: "2023 men's champions",
        teamName: 'DirectFN',
        runnerUpTeamName: null,
        imageUrl: '/images/winner-2023-men.webp',
        sortOrder: 3,
        isPublished: true,
        createdAt: new Date('2026-11-01T10:02:00.000Z'),
      },
    ],
    partners: [
      {
        id: '55555555-5555-4555-8555-555555555551',
        editionYear: 2025,
        name: 'Cloud Solutions International',
        tier: 'PLATINUM',
        logoUrl: '/images/partner-1.webp',
        websiteUrl: 'https://example.com/csi',
        darkBackground: false,
        sortOrder: 1,
        isPublished: true,
        createdAt: new Date('2026-11-01T10:00:00.000Z'),
      },
      {
        id: '55555555-5555-4555-8555-555555555552',
        editionYear: 2024,
        name: 'Legacy Sponsor',
        tier: 'GOLD',
        logoUrl: '/images/partner-legacy.webp',
        websiteUrl: null,
        darkBackground: true,
        sortOrder: 2,
        isPublished: true,
        createdAt: new Date('2026-11-01T10:00:00.000Z'),
      },
    ],
    announcements: [
      {
        id: '66666666-6666-4666-8666-666666666661',
        title: 'Registrations Open',
        body: 'Team registrations are now open!',
        severity: 'INFO',
        targetAudience: 'PUBLIC',
        isPinned: true,
        publishedAt: new Date(now - 3600 * 1000),
        expiresAt: new Date(now + 3600 * 1000),
        createdBy: '99999999-9999-4999-8999-999999999999',
        createdAt: new Date('2026-11-01T10:00:00.000Z'),
      },
    ],
  };
}

describe('Public CMS endpoints (/api/v1/public/*)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(() => {
    queryLog.length = 0;
    mockState = createDefaultState();
  });

  describe('GET /api/v1/public/landing', () => {
    it('returns 200 with aggregated payload, cache header, and 6 parallel queries', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/public/landing',
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe(
        'public, s-maxage=60, stale-while-revalidate=300',
      );
      expect(response.headers['x-request-id']).toMatch(/^req_/);
      expect(response.headers['x-ratelimit-limit']).toBe('120');

      const body = response.json();
      expect(body.meta.requestId).toBe(response.headers['x-request-id']);
      expect(typeof body.meta.timestamp).toBe('string');

      // 6 parallel queries plus the team-count query
      expect(queryLog).toHaveLength(7);

      // Event config + registrationOpen + internal updatedBy omitted
      expect(body.data.eventConfig).toMatchObject({
        editionYear: 2026,
        eventName: 'FIT Sixes 2K26',
        registrationOpen: true,
        partnerDisplayYear: 2025,
      });
      expect(body.data.eventConfig.updatedBy).toBeUndefined();

      // Stats: AUTO_COMPUTED gracefully falls back to manualValue in Phase 1, with bg alias
      expect(body.data.stats).toEqual([
        expect.objectContaining({
          key: 'undergraduates',
          value: 1000,
          mode: 'MANUAL',
          backgroundImageUrl: '/images/stat-undergraduates.webp',
          bg: '/images/stat-undergraduates.webp',
        }),
        expect.objectContaining({
          key: 'matches',
          value: 50,
          mode: 'AUTO_COMPUTED',
          backgroundImageUrl: '/images/stat-matches.webp',
          bg: '/images/stat-matches.webp',
        }),
      ]);

      // Winners include img & team aliases alongside imageUrl & teamName
      expect(body.data.winners[0]).toMatchObject({
        teamName: 'Revocare Solutions',
        team: 'Revocare Solutions',
        imageUrl: '/images/winner-2024-men.webp',
        img: '/images/winner-2024-men.webp',
      });

      // 3-column gallery & ringOrder-sorted ringPhotos
      expect(body.data.gallery).toHaveLength(3);
      expect(body.data.gallery[0]).toHaveLength(1);
      expect(body.data.gallery[1]).toHaveLength(1);
      expect(body.data.gallery[2]).toHaveLength(1);
      expect(body.data.ringPhotos.map((p: { id: string }) => p.id)).toEqual([
        '33333333-3333-4333-8333-333333333332',
        '33333333-3333-4333-8333-333333333331',
      ]);

      // Partners filtered to eventConfig.partnerDisplayYear (2025) with logo & dark aliases
      expect(body.data.partners).toHaveLength(1);
      expect(body.data.partners[0]).toMatchObject({
        name: 'Cloud Solutions International',
        logoUrl: '/images/partner-1.webp',
        logo: '/images/partner-1.webp',
        darkBackground: false,
        dark: false,
      });

      // Announcements exclude createdBy
      expect(body.data.announcements).toHaveLength(1);
      expect(body.data.announcements[0].createdBy).toBeUndefined();
    });

    it('returns 404 when no active event config exists', async () => {
      mockState.eventConfigs = [];

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/public/landing',
      });

      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({
        error: {
          code: 'NOT_FOUND',
          message: 'Active event configuration not found',
          requestId: response.headers['x-request-id'],
        },
      });
    });
  });

  describe('GET /api/v1/public/event-config', () => {
    it('returns 200 with Cache-Control and computed registrationOpen=false when window is null or closed', async () => {
      mockState.eventConfigs[0]!.registrationOpenAt = null;
      mockState.eventConfigs[0]!.registrationCloseAt = null;

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/public/event-config',
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe(
        'public, s-maxage=60, stale-while-revalidate=120',
      );
      expect(response.json().data.registrationOpen).toBe(false);
    });

    it('computes registrationOpen=false when registration has closed', async () => {
      const now = Date.now();
      mockState.eventConfigs[0]!.registrationOpenAt = new Date(now - 7200 * 1000);
      mockState.eventConfigs[0]!.registrationCloseAt = new Date(now - 3600 * 1000);

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/public/event-config',
      });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.registrationOpen).toBe(false);
    });
  });

  describe('GET /api/v1/public/how-to-register', () => {
    it('returns 200 with markdown guide, division rules, and contact info', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/public/how-to-register',
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe(
        'public, s-maxage=300, stale-while-revalidate=600',
      );

      const body = response.json();
      expect(body.data).toMatchObject({
        editionYear: 2026,
        eventName: 'FIT Sixes 2K26',
        howToRegisterMd: '## Steps\n1. Sign up\n2. Upload slip',
        registrationOpen: true,
        contactEmail: 'info@fitsixes.lk',
        contactPhone: '+94770000000',
        divisionsConfig: sampleDivisionsConfig,
      });
    });
  });

  describe('public team counts', () => {
    beforeEach(() => {
      mockState.eventConfigs[0]!.divisionsConfig = {
        MENS_INDUSTRY: { ...sampleDivisionsConfig.MENS_INDUSTRY!, maxTeams: 3 },
        WOMENS_INDUSTRY: sampleDivisionsConfig.WOMENS_INDUSTRY!,
      };
      mockState.teams = [
        { division: 'MENS_INDUSTRY', status: 'APPROVED' },
        { division: 'MENS_INDUSTRY', status: 'PENDING_VERIFICATION' },
        { division: 'MENS_INDUSTRY', status: 'PENDING_VERIFICATION' },
        { division: 'MENS_INDUSTRY', status: 'DRAFT' },
        { division: 'WOMENS_INDUSTRY', status: 'APPROVED' },
        { division: 'WOMENS_INDUSTRY', status: 'REJECTED' },
        { division: 'MENS_UNIVERSITY', status: 'APPROVED' },
      ];
    });

    const expectedCounts = {
      MENS_INDUSTRY: {
        maxTeams: 3,
        registeredTeams: 3,
        approvedTeams: 1,
        pendingTeams: 2,
        spotsLeft: 0,
        isFull: true,
      },
      WOMENS_INDUSTRY: {
        maxTeams: 16,
        registeredTeams: 1,
        approvedTeams: 1,
        pendingTeams: 0,
        spotsLeft: 15,
        isFull: false,
      },
    };

    it('counts submitted and approved teams per configured division on how-to-register', async () => {
      const response = await app.inject({ method: 'GET', url: '/api/v1/public/how-to-register' });

      expect(response.statusCode).toBe(200);
      expect(response.json().data.teamCounts).toEqual(expectedCounts);
    });

    it('includes the same counts on event-config and landing', async () => {
      const config = await app.inject({ method: 'GET', url: '/api/v1/public/event-config' });
      expect(config.json().data.teamCounts).toEqual(expectedCounts);

      const landing = await app.inject({ method: 'GET', url: '/api/v1/public/landing' });
      expect(landing.json().data.eventConfig.teamCounts).toEqual(expectedCounts);
    });
  });

  describe('GET /api/v1/public/winners', () => {
    it('returns paginated envelope with Cache-Control and respects page/limit/filter params', async () => {
      mockState.winnersTotal = 3;

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/public/winners?year=2024&division=MENS&page=2&limit=2&sort=editionYear:desc',
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe(
        'public, s-maxage=3600, stale-while-revalidate=86400',
      );

      const body = response.json();
      expect(body.data).toHaveLength(1);
      expect(body.data[0]).toMatchObject({
        teamName: 'DirectFN',
        team: 'DirectFN',
        imageUrl: '/images/winner-2023-men.webp',
        img: '/images/winner-2023-men.webp',
      });
      expect(body.pagination).toEqual({
        page: 2,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
      expect(body.meta.requestId).toBe(response.headers['x-request-id']);

      const itemQuery = queryLog.find((q) => q.table === winners && !q.isCount);
      expect(itemQuery).toMatchObject({ limit: 2, offset: 2 });
    });

    it('returns 400 VALIDATION_ERROR for invalid division or limit', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/public/winners?division=INVALID&limit=250',
      });

      expect(response.statusCode).toBe(400);
      const body = response.json();
      expect(body.error.code).toBe('VALIDATION_ERROR');
      expect(body.error.requestId).toBe(response.headers['x-request-id']);
      expect(Array.isArray(body.error.details)).toBe(true);
    });
  });

  describe('GET /api/v1/public/partners', () => {
    it('defaults year to active eventConfig.partnerDisplayYear when year query is omitted', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/public/partners',
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe(
        'public, s-maxage=3600, stale-while-revalidate=86400',
      );
      expect(queryLog.map((q) => q.table)).toEqual([eventConfigs, partners]);
      expect(response.json().data).toHaveLength(2);
    });

    it('skips eventConfig lookup when explicit year query param is provided', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/public/partners?year=2024',
      });

      expect(response.statusCode).toBe(200);
      expect(queryLog.map((q) => q.table)).toEqual([partners]);
      const body = response.json();
      expect(body.data[1]).toMatchObject({
        logoUrl: '/images/partner-legacy.webp',
        logo: '/images/partner-legacy.webp',
        darkBackground: true,
        dark: true,
      });
    });
  });

  describe('GET /api/v1/public/media', () => {
    it('returns 3-column gallery and ordered ringPhotos by default', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/public/media?year=2025',
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe(
        'public, s-maxage=300, stale-while-revalidate=3600',
      );

      const body = response.json();
      expect(body.data.gallery).toEqual([
        [expect.objectContaining({ src: '/images/gallery-1.webp' })],
        [expect.objectContaining({ src: '/images/gallery-2.webp' })],
        [expect.objectContaining({ src: '/images/gallery-3.webp' })],
      ]);
      expect(body.data.ringPhotos).toHaveLength(2);
    });

    it('returns empty gallery columns when ringOnly=true', async () => {
      mockState.mediaAssets = mockState.mediaAssets.filter((m) => m.showInRing);

      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/public/media?ringOnly=true',
      });

      expect(response.statusCode).toBe(200);
      const body = response.json();
      expect(body.data.gallery).toEqual([[], [], []]);
      expect(body.data.ringPhotos).toHaveLength(2);
    });

    it('returns 400 VALIDATION_ERROR for invalid ringOnly boolean string', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/public/media?ringOnly=yes',
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /api/v1/public/announcements', () => {
    it('returns 200 with Cache-Control and announcement list for PUBLIC audience', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/public/announcements?audience=PUBLIC',
      });

      expect(response.statusCode).toBe(200);
      expect(response.headers['cache-control']).toBe(
        'public, s-maxage=30, stale-while-revalidate=60',
      );

      const body = response.json();
      expect(body.data).toHaveLength(1);
      expect(body.data[0]).toMatchObject({
        title: 'Registrations Open',
        severity: 'INFO',
        targetAudience: 'PUBLIC',
        isPinned: true,
      });
    });

    it('filters strictly to PUBLIC when ?audience=PUBLIC and returns PUBLIC + ALL when omitted or ?audience=ALL', async () => {
      const now = Date.now();
      mockState.announcements.push(
        {
          id: '66666666-6666-4666-8666-666666666662',
          title: 'General Notice',
          body: 'Visible to everyone',
          severity: 'WARNING',
          targetAudience: 'ALL',
          isPinned: false,
          publishedAt: new Date(now - 1800 * 1000),
          expiresAt: null,
          createdBy: '99999999-9999-4999-8999-999999999999',
          createdAt: new Date('2026-11-01T11:00:00.000Z'),
        },
        {
          id: '66666666-6666-4666-8666-666666666663',
          title: 'Captains Briefing',
          body: 'Captains only notice',
          severity: 'URGENT',
          targetAudience: 'CAPTAINS',
          isPinned: true,
          publishedAt: new Date(now - 1800 * 1000),
          expiresAt: null,
          createdBy: '99999999-9999-4999-8999-999999999999',
          createdAt: new Date('2026-11-01T12:00:00.000Z'),
        },
        {
          id: '66666666-6666-4666-8666-666666666664',
          title: 'Expired Public Notice',
          body: 'Should not appear',
          severity: 'INFO',
          targetAudience: 'PUBLIC',
          isPinned: false,
          publishedAt: new Date(now - 7200 * 1000),
          expiresAt: new Date(now - 1000),
          createdBy: '99999999-9999-4999-8999-999999999999',
          createdAt: new Date('2026-11-01T09:00:00.000Z'),
        },
      );

      const publicOnlyRes = await app.inject({
        method: 'GET',
        url: '/api/v1/public/announcements?audience=PUBLIC',
      });
      expect(publicOnlyRes.statusCode).toBe(200);
      expect(publicOnlyRes.json().data.map((a: { id: string }) => a.id)).toEqual([
        '66666666-6666-4666-8666-666666666661',
      ]);

      const allRes = await app.inject({
        method: 'GET',
        url: '/api/v1/public/announcements?audience=ALL',
      });
      expect(allRes.statusCode).toBe(200);
      expect(allRes.json().data.map((a: { id: string }) => a.id)).toEqual([
        '66666666-6666-4666-8666-666666666661',
        '66666666-6666-4666-8666-666666666662',
      ]);

      const omittedRes = await app.inject({
        method: 'GET',
        url: '/api/v1/public/announcements',
      });
      expect(omittedRes.statusCode).toBe(200);
      expect(omittedRes.json().data.map((a: { id: string }) => a.id)).toEqual([
        '66666666-6666-4666-8666-666666666661',
        '66666666-6666-4666-8666-666666666662',
      ]);
    });

    it('rejects CAPTAINS audience on public announcements endpoint with 400', async () => {
      const response = await app.inject({
        method: 'GET',
        url: '/api/v1/public/announcements?audience=CAPTAINS',
      });

      expect(response.statusCode).toBe(400);
      expect(response.json().error.code).toBe('VALIDATION_ERROR');
    });
  });
});
