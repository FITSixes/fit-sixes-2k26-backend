import { and, asc, desc, eq, gt, inArray, isNotNull, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import { REGISTRATION_PLANS, type RegistrationPlan } from '../../config/registration-plans.js';
import { db } from '../../db/index.js';
import {
  announcements,
  eventConfigs,
  mediaAssets,
  partners,
  players,
  siteStats,
  teams,
  winners,
  type Announcement,
  type DivisionsConfig,
  type EventConfig,
  type MediaAsset,
  type Partner,
  type SiteStat,
  type Team,
  type Winner,
} from '../../db/schema/index.js';
import { NotFoundError } from '../../lib/errors.js';
import { paginatedQuery, parsePagination, parseSortOrder } from '../../lib/pagination.js';
import type { PaginationMeta } from '../../lib/response.js';
import type {
  PublicAnnouncementsQuery,
  PublicMediaQuery,
  PublicPartnersQuery,
  PublicWinnersQuery,
} from './public.schemas.js';

export interface PublicEventConfig {
  id: string;
  editionYear: number;
  eventName: string;
  eventStartAt: string | null;
  timezone: string;
  heroBadgeText: string;
  isPreviewMode: boolean;
  previewNoticeText: string;
  registrationOpenAt: string | null;
  registrationCloseAt: string | null;
  squadLockAt: string | null;
  registrationOpen: boolean;
  partnerSectionLabel: string;
  partnerDisplayYear: number;
  venueName: string | null;
  venueMapUrl: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  divisionsConfig: DivisionsConfig;
  teamCounts: PublicTeamCounts;
  updatedAt: string;
}

export interface PublicDivisionTeamCount {
  /** Team limit set by the admin in Event Config. */
  maxTeams: number;
  /** Submitted (awaiting review) plus approved teams. These are the teams that use up a spot. */
  registeredTeams: number;
  approvedTeams: number;
  pendingTeams: number;
  spotsLeft: number;
  isFull: boolean;
}

export type PublicTeamCounts = Partial<Record<Team['division'], PublicDivisionTeamCount>>;

export interface PublicHowToRegisterStep {
  stepNumber: number;
  title: string;
  description: string;
}

export interface PublicBankDetails {
  bankName: string;
  accountName: string;
  accountNumber: string;
  branch: string;
  referenceFormat?: string;
}

export interface PublicHowToRegister {
  editionYear: number;
  eventName: string;
  howToRegisterMd: string;
  registrationOpen: boolean;
  registrationOpenAt: string | null;
  registrationCloseAt: string | null;
  squadLockAt: string | null;
  divisionsConfig: DivisionsConfig;
  teamCounts: PublicTeamCounts;
  registrationPlans: readonly RegistrationPlan[];
  steps: PublicHowToRegisterStep[];
  bankDetails: PublicBankDetails | null;
  contactEmail: string | null;
  contactPhone: string | null;
  venueName: string | null;
  venueMapUrl: string | null;
}

export interface PublicSiteStat {
  id: string;
  key: string;
  label: string;
  value: number;
  suffix: string;
  backgroundImageUrl: string;
  bg: string;
  mode: 'MANUAL' | 'AUTO_COMPUTED';
  sortOrder: number;
}

export interface PublicMediaPhoto {
  id: string;
  src: string;
  alt: string;
  caption: string | null;
  width: number | null;
  height: number | null;
  editionYear: number;
}

export type PublicGalleryColumns = [
  PublicMediaPhoto[],
  PublicMediaPhoto[],
  PublicMediaPhoto[],
];

export interface PublicMediaResponse {
  gallery: PublicGalleryColumns;
  ringPhotos: PublicMediaPhoto[];
}

export interface PublicWinner {
  id: string;
  editionYear: number;
  division: string;
  title: string;
  teamName: string;
  team: string;
  runnerUpTeamName: string | null;
  imageUrl: string;
  img: string;
  sortOrder: number;
}

export interface PublicPartner {
  id: string;
  editionYear: number;
  name: string;
  tier: string;
  logoUrl: string;
  logo: string;
  websiteUrl: string | null;
  darkBackground: boolean;
  dark: boolean;
  sortOrder: number;
}

export interface PublicAnnouncement {
  id: string;
  title: string;
  body: string;
  severity: 'INFO' | 'WARNING' | 'URGENT';
  targetAudience: 'ALL' | 'CAPTAINS' | 'PUBLIC';
  isPinned: boolean;
  publishedAt: string | null;
  expiresAt: string | null;
  createdAt: string;
}

export interface PublicLandingPayload {
  eventConfig: PublicEventConfig;
  stats: PublicSiteStat[];
  gallery: PublicGalleryColumns;
  ringPhotos: PublicMediaPhoto[];
  winners: PublicWinner[];
  partners: PublicPartner[];
  announcements: PublicAnnouncement[];
}

const WINNER_SORT_FIELDS = ['sortOrder', 'editionYear', 'createdAt'] as const;

const WINNER_SORT_COLUMNS = {
  sortOrder: winners.sortOrder,
  editionYear: winners.editionYear,
  createdAt: winners.createdAt,
} as const;

/**
 * Computes whether online team registration is currently open based on configured timestamps.
 */
export function isRegistrationOpen(
  config: Pick<EventConfig, 'registrationOpenAt' | 'registrationCloseAt'>,
  now: Date = new Date(),
): boolean {
  if (!config.registrationOpenAt) {
    return false;
  }

  const nowMs = now.getTime();
  if (nowMs < config.registrationOpenAt.getTime()) {
    return false;
  }

  if (config.registrationCloseAt && nowMs > config.registrationCloseAt.getTime()) {
    return false;
  }

  return true;
}

function toIsoOrNull(date: Date | null | undefined): string | null {
  return date ? date.toISOString() : null;
}

/**
 * Counts teams that hold a spot (submitted or approved) in each configured division,
 * using the same rule that is enforced when a team is submitted.
 */
export async function getTeamCounts(
  config: Pick<EventConfig, 'editionYear' | 'divisionsConfig'>,
): Promise<PublicTeamCounts> {
  const rows = await db
    .select({ division: teams.division, status: teams.status })
    .from(teams)
    .where(
      and(
        eq(teams.editionYear, config.editionYear),
        inArray(teams.status, ['APPROVED', 'PENDING_VERIFICATION']),
      ),
    );

  const counts: PublicTeamCounts = {};
  for (const [division, rule] of Object.entries(config.divisionsConfig ?? {}) as [
    Team['division'],
    DivisionsConfig[Team['division']],
  ][]) {
    if (!rule) continue;
    const divisionRows = rows.filter(
      (row) =>
        row.division === division &&
        (row.status === 'APPROVED' || row.status === 'PENDING_VERIFICATION'),
    );
    const approvedTeams = divisionRows.filter((row) => row.status === 'APPROVED').length;
    const registeredTeams = divisionRows.length;
    const spotsLeft = Math.max(rule.maxTeams - registeredTeams, 0);
    counts[division] = {
      maxTeams: rule.maxTeams,
      registeredTeams,
      approvedTeams,
      pendingTeams: registeredTeams - approvedTeams,
      spotsLeft,
      isFull: spotsLeft === 0,
    };
  }
  return counts;
}

function mapToPublicEventConfig(
  config: EventConfig,
  teamCounts: PublicTeamCounts,
  now: Date = new Date(),
): PublicEventConfig {
  return {
    id: config.id,
    editionYear: config.editionYear,
    eventName: config.eventName,
    eventStartAt: toIsoOrNull(config.eventStartAt),
    timezone: config.timezone,
    heroBadgeText: config.heroBadgeText,
    isPreviewMode: config.isPreviewMode,
    previewNoticeText: config.previewNoticeText,
    registrationOpenAt: toIsoOrNull(config.registrationOpenAt),
    registrationCloseAt: toIsoOrNull(config.registrationCloseAt),
    squadLockAt: toIsoOrNull(config.squadLockAt),
    registrationOpen: isRegistrationOpen(config, now),
    partnerSectionLabel: config.partnerSectionLabel,
    partnerDisplayYear: config.partnerDisplayYear,
    venueName: config.venueName,
    venueMapUrl: config.venueMapUrl,
    contactEmail: config.contactEmail,
    contactPhone: config.contactPhone,
    divisionsConfig: config.divisionsConfig,
    teamCounts,
    updatedAt: config.updatedAt.toISOString(),
  };
}

/**
 * Resolves a site stat value, computing live participant or organization counts when configured.
 */
export async function resolveStatValue(
  stat: SiteStat,
  activeEditionYear: number,
): Promise<number> {
  if (stat.mode !== 'AUTO_COMPUTED') {
    return stat.manualValue;
  }

  if (stat.computedSource === 'PARTICIPANTS') {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(players)
      .innerJoin(teams, eq(players.teamId, teams.id))
      .where(and(eq(teams.status, 'APPROVED'), eq(teams.editionYear, activeEditionYear)));

    return row?.count ?? 0;
  }

  if (stat.computedSource === 'ORGANIZATIONS') {
    const [row] = await db
      .select({ count: sql<number>`count(distinct ${teams.organizationName})::int` })
      .from(teams)
      .where(and(eq(teams.status, 'APPROVED'), eq(teams.editionYear, activeEditionYear)));

    return row?.count ?? 0;
  }

  // MATCHES (Phase 3) and unset computedSource fall back to manualValue.
  return stat.manualValue;
}

async function mapToPublicStat(stat: SiteStat, activeEditionYear: number): Promise<PublicSiteStat> {
  return {
    id: stat.id,
    key: stat.key,
    label: stat.label,
    value: await resolveStatValue(stat, activeEditionYear),
    suffix: stat.suffix,
    backgroundImageUrl: stat.backgroundImageUrl,
    bg: stat.backgroundImageUrl,
    mode: stat.mode,
    sortOrder: stat.sortOrder,
  };
}

function mapToPublicMediaPhoto(item: MediaAsset): PublicMediaPhoto {
  return {
    id: item.id,
    src: item.imageUrl,
    alt: item.altText,
    caption: item.caption,
    width: item.width,
    height: item.height,
    editionYear: item.editionYear,
  };
}

function buildMediaCollections(items: MediaAsset[]): PublicMediaResponse {
  const gallery: PublicGalleryColumns = [[], [], []];

  for (const item of items) {
    const columnIndex = item.galleryColumn - 1;
    const column = gallery[columnIndex];
    if (column) {
      column.push(mapToPublicMediaPhoto(item));
    }
  }

  const ringPhotos = items
    .filter((item) => item.showInRing)
    .sort(
      (a, b) =>
        (a.ringOrder ?? Number.MAX_SAFE_INTEGER) - (b.ringOrder ?? Number.MAX_SAFE_INTEGER),
    )
    .map(mapToPublicMediaPhoto);

  return { gallery, ringPhotos };
}

function mapToPublicWinner(winner: Winner): PublicWinner {
  return {
    id: winner.id,
    editionYear: winner.editionYear,
    division: winner.division,
    title: winner.title,
    teamName: winner.teamName,
    team: winner.teamName,
    runnerUpTeamName: winner.runnerUpTeamName,
    imageUrl: winner.imageUrl,
    img: winner.imageUrl,
    sortOrder: winner.sortOrder,
  };
}

function mapToPublicPartner(partner: Partner): PublicPartner {
  return {
    id: partner.id,
    editionYear: partner.editionYear,
    name: partner.name,
    tier: partner.tier,
    logoUrl: partner.logoUrl,
    logo: partner.logoUrl,
    websiteUrl: partner.websiteUrl,
    darkBackground: partner.darkBackground,
    dark: partner.darkBackground,
    sortOrder: partner.sortOrder,
  };
}

export function mapToPublicAnnouncement(announcement: Announcement): PublicAnnouncement {
  return {
    id: announcement.id,
    title: announcement.title,
    body: announcement.body,
    severity: announcement.severity,
    targetAudience: announcement.targetAudience,
    isPinned: announcement.isPinned,
    publishedAt: toIsoOrNull(announcement.publishedAt),
    expiresAt: toIsoOrNull(announcement.expiresAt),
    createdAt: announcement.createdAt.toISOString(),
  };
}

export function buildActiveAnnouncementWhere(
  now: Date,
  audiences: ReadonlyArray<'PUBLIC' | 'ALL' | 'CAPTAINS'>,
): SQL | undefined {
  const audienceCondition =
    audiences.length === 1
      ? eq(announcements.targetAudience, audiences[0]!)
      : inArray(announcements.targetAudience, [...audiences]);

  return and(
    isNotNull(announcements.publishedAt),
    lte(announcements.publishedAt, now),
    or(isNull(announcements.expiresAt), gt(announcements.expiresAt, now)),
    audienceCondition,
  );
}

async function getActiveEventConfigRow(): Promise<EventConfig> {
  const rows = await db
    .select()
    .from(eventConfigs)
    .where(eq(eventConfigs.isActive, true))
    .limit(1);

  const config = rows[0];
  if (!config) {
    throw new NotFoundError('Active event configuration not found');
  }

  return config;
}

/**
 * Fetches all data required for the public landing page in 6 parallel database queries.
 */
export async function getLandingData(): Promise<PublicLandingPayload> {
  const now = new Date();

  const [configRows, statRows, mediaRows, winnerRows, partnerRows, announcementRows] =
    await Promise.all([
      db.select().from(eventConfigs).where(eq(eventConfigs.isActive, true)).limit(1),
      db
        .select()
        .from(siteStats)
        .where(eq(siteStats.isPublished, true))
        .orderBy(asc(siteStats.sortOrder)),
      db
        .select()
        .from(mediaAssets)
        .where(eq(mediaAssets.isPublished, true))
        .orderBy(
          asc(mediaAssets.galleryColumn),
          asc(mediaAssets.galleryOrder),
          asc(mediaAssets.createdAt),
        ),
      db
        .select()
        .from(winners)
        .where(eq(winners.isPublished, true))
        .orderBy(asc(winners.sortOrder), desc(winners.editionYear)),
      db
        .select()
        .from(partners)
        .where(eq(partners.isPublished, true))
        .orderBy(asc(partners.sortOrder), asc(partners.name)),
      db
        .select()
        .from(announcements)
        .where(buildActiveAnnouncementWhere(now, ['PUBLIC', 'ALL']))
        .orderBy(
          desc(announcements.isPinned),
          desc(announcements.publishedAt),
          desc(announcements.createdAt),
        ),
    ]);

  const activeConfig = configRows[0];
  if (!activeConfig) {
    throw new NotFoundError('Active event configuration not found');
  }

  const [resolvedStats, teamCounts] = await Promise.all([
    Promise.all(statRows.map((stat) => mapToPublicStat(stat, activeConfig.editionYear))),
    getTeamCounts(activeConfig),
  ]);
  const { gallery, ringPhotos } = buildMediaCollections(mediaRows);
  const activePartners = partnerRows.filter(
    (partner) => partner.editionYear === activeConfig.partnerDisplayYear,
  );

  return {
    eventConfig: mapToPublicEventConfig(activeConfig, teamCounts, now),
    stats: resolvedStats,
    gallery,
    ringPhotos,
    winners: winnerRows.map(mapToPublicWinner),
    partners: activePartners.map(mapToPublicPartner),
    announcements: announcementRows.map(mapToPublicAnnouncement),
  };
}

/**
 * Returns the active edition configuration along with computed registration status.
 */
export async function getEventConfig(): Promise<PublicEventConfig> {
  const activeConfig = await getActiveEventConfigRow();
  return mapToPublicEventConfig(activeConfig, await getTeamCounts(activeConfig));
}

const DEFAULT_HOW_TO_REGISTER_STEPS: PublicHowToRegisterStep[] = [
  {
    stepNumber: 1,
    title: 'Visit the Official Website',
    description: 'Select "Sign Up" to begin your team registration for FIT SIXES 2K26.',
  },
  {
    stepNumber: 2,
    title: 'Sign Up & Verify Email',
    description:
      'Fill in your organization details (use your corporate email address for company teams) and verify your account via the link sent to your email.',
  },
  {
    stepNumber: 3,
    title: 'Sign In',
    description: 'Once your account is created, log in to access the Captain Portal.',
  },
  {
    stepNumber: 4,
    title: 'Add, Save or Edit Teams',
    description: 'Add your teams after logging in. Drafts are saved so you can edit them later.',
  },
  {
    stepNumber: 5,
    title: 'Confirm Your Teams',
    description:
      'Enter your 6 main players plus up to 2 optional reserve players and confirm your team registration.',
  },
  {
    stepNumber: 6,
    title: 'Upload Payment Slips & Documents',
    description:
      'Submit all payment slips together as a single document alongside required team documents and wait for committee approval.',
  },
  {
    stepNumber: 7,
    title: 'Committee Approval',
    description:
      'Once the organizing committee checks and approves your documents, you will receive an official confirmation email for FIT SIXES 2K26.',
  },
];

const OFFICIAL_BANK_DETAILS: PublicBankDetails = {
  bankName: 'Bank of Ceylon',
  accountName: "IT Faculty Students' Union",
  accountNumber: '74704423',
  branch: 'University of Moratuwa branch (Branch Code: 631)',
  referenceFormat:
    'Company / Team Name — upload all payment slips together as a single document.',
};

/**
 * Returns registration instructions, division rules/fees, and organizer contact details.
 */
export async function getHowToRegister(): Promise<PublicHowToRegister> {
  const activeConfig = await getActiveEventConfigRow();
  const now = new Date();

  return {
    editionYear: activeConfig.editionYear,
    eventName: activeConfig.eventName,
    howToRegisterMd: activeConfig.howToRegisterMd,
    registrationOpen: isRegistrationOpen(activeConfig, now),
    registrationOpenAt: toIsoOrNull(activeConfig.registrationOpenAt),
    registrationCloseAt: toIsoOrNull(activeConfig.registrationCloseAt),
    squadLockAt: toIsoOrNull(activeConfig.squadLockAt),
    divisionsConfig: activeConfig.divisionsConfig,
    teamCounts: await getTeamCounts(activeConfig),
    registrationPlans: REGISTRATION_PLANS,
    steps: DEFAULT_HOW_TO_REGISTER_STEPS,
    bankDetails: OFFICIAL_BANK_DETAILS,
    contactEmail: activeConfig.contactEmail,
    contactPhone: activeConfig.contactPhone,
    venueName: activeConfig.venueName,
    venueMapUrl: activeConfig.venueMapUrl,
  };
}

/**
 * Returns paginated published historical winners filtered by optional edition year and division.
 */
export async function getWinners(
  query: PublicWinnersQuery,
): Promise<{ items: PublicWinner[]; pagination: PaginationMeta }> {
  const conditions: SQL[] = [eq(winners.isPublished, true)];

  if (query.year !== undefined) {
    conditions.push(eq(winners.editionYear, query.year));
  }
  if (query.division !== undefined) {
    conditions.push(eq(winners.division, query.division));
  }

  const whereClause = and(...conditions);
  const { page, limit } = parsePagination({ page: query.page, limit: query.limit });
  const { field, direction } = parseSortOrder(query.sort, WINNER_SORT_FIELDS, 'sortOrder', 'asc');
  const sortColumn = WINNER_SORT_COLUMNS[field];
  const primaryOrder = direction === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const result = await paginatedQuery({
    page,
    limit,
    fetchItems: ({ limit: pageLimit, offset }) =>
      db
        .select()
        .from(winners)
        .where(whereClause)
        .orderBy(primaryOrder, desc(winners.editionYear))
        .limit(pageLimit)
        .offset(offset),
    fetchCount: async () => {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(winners)
        .where(whereClause);
      return row?.count ?? 0;
    },
  });

  return {
    items: result.items.map(mapToPublicWinner),
    pagination: result.pagination,
  };
}

/**
 * Returns published partners for the requested edition year or the active config's partnerDisplayYear.
 */
export async function getPartners(query: PublicPartnersQuery): Promise<PublicPartner[]> {
  const targetYear = query.year ?? (await getActiveEventConfigRow()).partnerDisplayYear;

  const rows = await db
    .select()
    .from(partners)
    .where(and(eq(partners.isPublished, true), eq(partners.editionYear, targetYear)))
    .orderBy(asc(partners.sortOrder), asc(partners.name));

  return rows.map(mapToPublicPartner);
}

/**
 * Returns published gallery columns and ordered PhotoRing items, optionally restricted to ringOnly or year.
 */
export async function getMedia(query: PublicMediaQuery): Promise<PublicMediaResponse> {
  const conditions: SQL[] = [eq(mediaAssets.isPublished, true)];

  if (query.year !== undefined) {
    conditions.push(eq(mediaAssets.editionYear, query.year));
  }

  if (query.ringOnly) {
    conditions.push(eq(mediaAssets.showInRing, true));
    const ringRows = await db
      .select()
      .from(mediaAssets)
      .where(and(...conditions))
      .orderBy(asc(mediaAssets.ringOrder), asc(mediaAssets.createdAt));

    return {
      gallery: [[], [], []],
      ringPhotos: ringRows.map(mapToPublicMediaPhoto),
    };
  }

  const rows = await db
    .select()
    .from(mediaAssets)
    .where(and(...conditions))
    .orderBy(
      asc(mediaAssets.galleryColumn),
      asc(mediaAssets.galleryOrder),
      asc(mediaAssets.createdAt),
    );

  return buildMediaCollections(rows);
}

/**
 * Returns currently published, non-expired public announcements ordered by pinned state and recency.
 */
export async function getAnnouncements(
  query: PublicAnnouncementsQuery,
): Promise<PublicAnnouncement[]> {
  const now = new Date();
  const audiences: Array<'PUBLIC' | 'ALL'> =
    query.audience === 'PUBLIC' ? ['PUBLIC'] : ['PUBLIC', 'ALL'];

  const rows = await db
    .select()
    .from(announcements)
    .where(buildActiveAnnouncementWhere(now, audiences))
    .orderBy(
      desc(announcements.isPinned),
      desc(announcements.publishedAt),
      desc(announcements.createdAt),
    );

  return rows.map(mapToPublicAnnouncement);
}
