import { randomUUID } from 'node:crypto';
import { and, asc, desc, DrizzleQueryError, eq, inArray, ne, notInArray, sql } from 'drizzle-orm';
import type { UserRole } from '../../config/constants.js';
import { REGISTRATION_PLANS, splitPlanFee } from '../../config/registration-plans.js';
import { db, withTransaction, type Database, type TransactionDatabase } from '../../db/index.js';
import {
  announcements,
  eventConfigs,
  paymentSlips,
  players,
  teams,
  users,
  type DivisionRuleConfig,
  type EventConfig,
  type NewTeam,
  type PaymentSlip,
  type PendingTeamChanges,
  type Player,
  type Team,
  type User,
} from '../../db/schema/index.js';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  type ErrorDetail,
} from '../../lib/errors.js';
import { writeAuditLog } from '../../services/audit.service.js';
import { sendTeamSubmittedEmail } from '../../services/email.service.js';
import {
  buildActiveAnnouncementWhere,
  mapToPublicAnnouncement,
  type PublicAnnouncement,
} from '../public/public.service.js';
import { companyKey, isSameCompany } from './company.js';
import type {
  ChangePlanRegistrationBody,
  CreatePlanRegistrationBody,
  CreateTeamBody,
  PlayerInput,
  UpdateTeamBody,
} from './teams.schemas.js';

export const MAX_DRAFTS_PER_USER = 5;

const CAPTAIN_WITHDRAWABLE_STATUSES = new Set<Team['status']>([
  'DRAFT',
  'CHANGES_REQUESTED',
  'WAITLISTED',
  'PENDING_VERIFICATION',
]);

const COMPANY_DIVISIONS: Team['division'][] = ['MENS_INDUSTRY', 'WOMENS_INDUSTRY'];

/** Submitted teams: a captain's edits wait for an admin instead of applying at once. */
const CHANGE_REQUEST_STATUSES = new Set<Team['status']>([
  'PENDING_VERIFICATION',
  'WAITLISTED',
  'APPROVED',
]);

export type TeamsDbClient = Database | TransactionDatabase;

export interface TeamActor {
  userId: string;
  role: UserRole;
  ipAddress?: string | null;
}

export type PublicPaymentSlip = Omit<PaymentSlip, 'fileKey'>;

export interface TeamWithDetails extends Team {
  players: Player[];
  paymentSlips: PublicPaymentSlip[];
}

export interface PlanRegistration {
  registrationGroupId: string;
  plan: string;
  totalFeeLkr: number;
  /** Still to be paid, after payment slips already uploaded for this registration. */
  amountDueLkr: number;
  teams: TeamWithDetails[];
}

export interface NormalizedPlayerRecord {
  index: number;
  fullName: string;
  role: PlayerInput['role'];
  isCaptain: boolean;
  isSubstitute: boolean;
  identifierType: PlayerInput['identifierType'];
  identifierNumber: string;
  jerseyNumber: number | null;
  tshirtSize: string | null;
}

export function isUniqueViolation(error: unknown): boolean {
  // Drizzle wraps driver errors, leaving the Postgres code on `cause`.
  const source = error instanceof DrizzleQueryError ? error.cause : error;
  return (
    typeof source === 'object' &&
    source !== null &&
    'code' in source &&
    (source as { code?: string }).code === '23505'
  );
}

export function toPublicPaymentSlip(slip: PaymentSlip): PublicPaymentSlip {
  const { fileKey: _fileKey, ...rest } = slip;
  return rest;
}

export function assertTeamAccess(
  team: Team,
  actor: TeamActor,
  options: { allowReviewer?: boolean } = {},
): void {
  if (actor.role === 'ADMIN') {
    return;
  }
  if (options.allowReviewer && actor.role === 'REVIEWER') {
    return;
  }
  if (team.captainUserId === actor.userId) {
    return;
  }

  throw new ForbiddenError('You do not have permission to access this team', 'FORBIDDEN');
}

export async function getActiveEventConfig(client: TeamsDbClient = db): Promise<EventConfig> {
  const [config] = await client
    .select()
    .from(eventConfigs)
    .where(eq(eventConfigs.isActive, true))
    .limit(1);

  if (!config) {
    throw new NotFoundError('Active event configuration not found', 'EVENT_CONFIG_NOT_FOUND');
  }

  return config;
}

export async function getEventConfigForEdition(
  client: TeamsDbClient,
  editionYear: number,
): Promise<EventConfig> {
  const [editionConfig] = await client
    .select()
    .from(eventConfigs)
    .where(eq(eventConfigs.editionYear, editionYear))
    .limit(1);

  if (editionConfig) {
    return editionConfig;
  }

  return getActiveEventConfig(client);
}

export function assertRegistrationWindowOpen(
  config: Pick<EventConfig, 'registrationOpenAt' | 'registrationCloseAt'>,
  now: Date = new Date(),
): void {
  if (!config.registrationOpenAt) {
    throw new ForbiddenError('Team registration is currently closed', 'REGISTRATION_CLOSED');
  }

  const nowMs = now.getTime();
  if (nowMs < config.registrationOpenAt.getTime()) {
    throw new ForbiddenError('Team registration has not opened yet', 'REGISTRATION_CLOSED');
  }

  if (config.registrationCloseAt && nowMs > config.registrationCloseAt.getTime()) {
    throw new ForbiddenError('Team registration has closed', 'REGISTRATION_CLOSED');
  }
}

export function getEnabledDivisionRule(
  config: EventConfig,
  division: Team['division'],
): DivisionRuleConfig {
  const rule = config.divisionsConfig?.[division];
  if (!rule || !rule.enabled) {
    throw new ForbiddenError(
      `Registration is currently disabled for division ${division}`,
      'DIVISION_DISABLED',
    );
  }
  return rule;
}

function normalizeSquadInput(
  playersInput: ReadonlyArray<{
    fullName: string;
    role: PlayerInput['role'];
    isCaptain: boolean;
    isSubstitute: boolean;
    identifierType: PlayerInput['identifierType'];
    identifierNumber: string;
    jerseyNumber?: number | null;
    tshirtSize?: string | null;
  }>,
): NormalizedPlayerRecord[] {
  return playersInput.map((player, index) => ({
    index,
    fullName: player.fullName.trim(),
    role: player.role,
    isCaptain: Boolean(player.isCaptain),
    isSubstitute: Boolean(player.isSubstitute),
    identifierType: player.identifierType,
    identifierNumber: player.identifierNumber.trim().toUpperCase(),
    jerseyNumber: player.jerseyNumber ?? null,
    tshirtSize: player.tshirtSize ?? null,
  }));
}

/** Checks a squad's upper limits. It may be incomplete: missing players and IDs can be added later. */
export function validateSquadStructure(
  playersInput: ReadonlyArray<{
    fullName: string;
    role: PlayerInput['role'];
    isCaptain: boolean;
    isSubstitute: boolean;
    identifierType: PlayerInput['identifierType'];
    identifierNumber: string;
    jerseyNumber?: number | null;
    tshirtSize?: string | null;
  }>,
  divisionRule: Pick<DivisionRuleConfig, 'maxSquadSize'>,
): NormalizedPlayerRecord[] {
  const maxSize = divisionRule.maxSquadSize ?? 8;

  if (playersInput.length > maxSize) {
    throw new ValidationError(
      `Squad can contain at most ${maxSize} players`,
      [
        {
          field: 'players',
          issue: 'INVALID_SQUAD_SIZE',
          message: `Expected at most ${maxSize} players, received ${playersInput.length}`,
        },
      ],
    );
  }

  const normalized = normalizeSquadInput(playersInput);
  const captainCount = normalized.filter((player) => player.isCaptain).length;
  if (captainCount > 1) {
    throw new ValidationError('Squad can have only 1 captain', [
      {
        field: 'players',
        issue: 'INVALID_CAPTAIN_COUNT',
        message: `Expected at most 1 captain, received ${captainCount}`,
      },
    ]);
  }

  const subCount = normalized.filter((player) => player.isSubstitute).length;
  const playingCount = normalized.length - subCount;
  if (subCount > 2 || playingCount > 6) {
    throw new ValidationError(
      'Squad can have at most 6 playing members and 2 substitutes',
      [
        {
          field: 'players',
          issue: 'INVALID_SUBSTITUTE_COUNT',
          message: `Received ${playingCount} playing members and ${subCount} substitutes`,
        },
      ],
    );
  }

  const seenIds = new Set<string>();
  const intraDuplicates: ErrorDetail[] = [];

  for (const player of normalized) {
    if (!player.identifierNumber) continue;
    if (seenIds.has(player.identifierNumber)) {
      intraDuplicates.push({
        field: `players.${player.index}.identifierNumber`,
        issue: 'DUPLICATE_PLAYER_ID',
        message: `Duplicate player identifier "${player.identifierNumber}" within squad`,
      });
    }
    seenIds.add(player.identifierNumber);
  }

  if (intraDuplicates.length > 0) {
    throw new ValidationError('Squad contains duplicate player identifiers', intraDuplicates);
  }

  return normalized;
}

export async function assertNoCrossTeamPlayerConflicts(
  client: TeamsDbClient,
  params: {
    teamId: string;
    editionYear: number;
    division: Team['division'];
    normalizedPlayers: ReadonlyArray<Pick<NormalizedPlayerRecord, 'index' | 'identifierNumber'>>;
  },
): Promise<void> {
  const identifierNumbers = params.normalizedPlayers
    .map((p) => p.identifierNumber)
    .filter(Boolean);
  if (identifierNumbers.length === 0) {
    return;
  }

  const conflicts = await client
    .select({
      identifierNumber: players.identifierNumber,
      teamId: teams.id,
    })
    .from(players)
    .innerJoin(teams, eq(players.teamId, teams.id))
    .where(
      and(
        eq(teams.editionYear, params.editionYear),
        eq(teams.division, params.division),
        inArray(teams.status, ['APPROVED', 'PENDING_VERIFICATION']),
        ne(teams.id, params.teamId),
        inArray(players.identifierNumber, identifierNumbers),
      ),
    );

  if (conflicts.length === 0) {
    return;
  }

  const conflictSet = new Set(conflicts.map((row) => row.identifierNumber.trim().toUpperCase()));
  const details: ErrorDetail[] = params.normalizedPlayers
    .filter((player) => conflictSet.has(player.identifierNumber))
    .map((player) => ({
      field: `players.${player.index}.identifierNumber`,
      issue: 'DUPLICATE_PLAYER_ID',
      message: `Player identifier "${player.identifierNumber}" is already registered with another active team in this division`,
    }));

  throw new ConflictError(
    'One or more players are already registered with another active team in this division',
    details,
    'DUPLICATE_PLAYER_ID',
  );
}

export async function assertTeamNameAvailable(
  client: TeamsDbClient,
  params: {
    editionYear: number;
    division: Team['division'];
    teamName: string;
    excludeTeamId?: string;
  },
): Promise<void> {
  const conditions = [
    eq(teams.editionYear, params.editionYear),
    eq(teams.division, params.division),
    eq(sql`lower(${teams.teamName})`, params.teamName.toLowerCase()),
    ne(teams.status, 'WITHDRAWN'),
  ];

  if (params.excludeTeamId) {
    conditions.push(ne(teams.id, params.excludeTeamId));
  }

  const [existing] = await client
    .select({ id: teams.id })
    .from(teams)
    .where(and(...conditions))
    .limit(1);

  if (existing) {
    throw teamNameTakenError(params.teamName);
  }
}

async function loadTeamRelations(
  teamId: string,
  client: TeamsDbClient = db,
): Promise<{ teamPlayers: Player[]; teamSlips: PaymentSlip[] }> {
  const [teamPlayers, teamSlips] = await Promise.all([
    client
      .select()
      .from(players)
      .where(eq(players.teamId, teamId))
      .orderBy(desc(players.isCaptain), asc(players.isSubstitute), asc(players.createdAt)),
    client
      .select()
      .from(paymentSlips)
      .where(eq(paymentSlips.teamId, teamId))
      .orderBy(desc(paymentSlips.createdAt)),
  ]);

  return { teamPlayers, teamSlips };
}

export async function loadTeamDetails(
  teamId: string,
  client: TeamsDbClient = db,
): Promise<TeamWithDetails> {
  const [team] = await client.select().from(teams).where(eq(teams.id, teamId)).limit(1);

  if (!team) {
    throw new NotFoundError('Team not found', 'TEAM_NOT_FOUND');
  }

  const { teamPlayers, teamSlips } = await loadTeamRelations(teamId, client);

  return {
    ...team,
    players: teamPlayers,
    paymentSlips: teamSlips.map(toPublicPaymentSlip),
  };
}

/**
 * Lists all teams owned by the authenticated captain along with squad players and payment slips.
 */
export async function listMyTeams(userId: string): Promise<TeamWithDetails[]> {
  const myTeams = await db
    .select()
    .from(teams)
    .where(eq(teams.captainUserId, userId))
    .orderBy(desc(teams.createdAt));

  if (myTeams.length === 0) {
    return [];
  }

  const teamIds = myTeams.map((team) => team.id);
  const [allPlayers, allSlips] = await Promise.all([
    db
      .select()
      .from(players)
      .where(inArray(players.teamId, teamIds))
      .orderBy(desc(players.isCaptain), asc(players.isSubstitute), asc(players.createdAt)),
    db
      .select()
      .from(paymentSlips)
      .where(inArray(paymentSlips.teamId, teamIds))
      .orderBy(desc(paymentSlips.createdAt)),
  ]);

  const playersByTeam = new Map<string, Player[]>();
  for (const player of allPlayers) {
    const list = playersByTeam.get(player.teamId) ?? [];
    list.push(player);
    playersByTeam.set(player.teamId, list);
  }

  const slipsByTeam = new Map<string, PublicPaymentSlip[]>();
  for (const slip of allSlips) {
    const list = slipsByTeam.get(slip.teamId) ?? [];
    list.push(toPublicPaymentSlip(slip));
    slipsByTeam.set(slip.teamId, list);
  }

  return myTeams.map((team) => ({
    ...team,
    players: playersByTeam.get(team.id) ?? [],
    paymentSlips: slipsByTeam.get(team.id) ?? [],
  }));
}

async function assertDraftCapacity(
  client: TeamsDbClient,
  userId: string,
  newDrafts = 1,
): Promise<void> {
  const [draftCountRow] = await client
    .select({ count: sql<number>`count(*)::int` })
    .from(teams)
    .where(and(eq(teams.captainUserId, userId), eq(teams.status, 'DRAFT')));

  if ((draftCountRow?.count ?? 0) + newDrafts > MAX_DRAFTS_PER_USER) {
    throw new ConflictError(
      `Maximum limit of ${MAX_DRAFTS_PER_USER} draft teams reached`,
      [
        {
          field: 'teams',
          issue: 'MAX_DRAFTS_REACHED',
          message: `You cannot have more than ${MAX_DRAFTS_PER_USER} active draft teams`,
        },
      ],
      'MAX_DRAFTS_REACHED',
    );
  }
}

async function insertDraftTeam(
  client: TeamsDbClient,
  values: NewTeam & { editionYear: number },
): Promise<TeamWithDetails> {
  await assertTeamNameAvailable(client, values);

  let createdTeam: Team | undefined;
  try {
    [createdTeam] = await client
      .insert(teams)
      .values({ ...values, status: 'DRAFT' })
      .returning();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw teamNameTakenError(values.teamName);
    }
    throw error;
  }

  if (!createdTeam) {
    throw new Error('Failed to create team record');
  }

  return {
    ...createdTeam,
    players: [],
    paymentSlips: [],
  };
}

async function getUser(client: TeamsDbClient, userId: string): Promise<User> {
  const [user] = await client.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) {
    throw new NotFoundError('User not found');
  }
  return user;
}

/** Sums the non-rejected slips of a plan, counting a slip shared by several of its teams once. */
/** Total paid toward a plan. A slip is recorded on every team of the plan, so each file counts once. */
export async function getPlanPaidLkr(client: TeamsDbClient, registrationGroupId: string): Promise<number> {
  const planTeams = await client
    .select({ id: teams.id })
    .from(teams)
    .where(eq(teams.registrationGroupId, registrationGroupId));
  const slips = await client
    .select()
    .from(paymentSlips)
    .where(
      and(
        inArray(
          paymentSlips.teamId,
          planTeams.map((team) => team.id),
        ),
        ne(paymentSlips.status, 'REJECTED'),
      ),
    );

  const amountByFile = new Map(slips.map((slip) => [slip.fileKey, slip.paidAmountLkr]));
  return [...amountByFile.values()].reduce((sum, amount) => sum + amount, 0);
}

/**
 * Creates a new DRAFT team after validating active registration window, division status, draft cap, and team name uniqueness.
 * Company teams go through registration plans unless the account is a higher-tier partner.
 */
export async function createTeam(
  userId: string,
  input: CreateTeamBody,
  role: UserRole = 'CAPTAIN',
): Promise<TeamWithDetails> {
  const config = await getActiveEventConfig(db);
  assertRegistrationWindowOpen(config);
  const divisionRule = getEnabledDivisionRule(config, input.division);

  if (role !== 'ADMIN') {
    const user = await getUser(db, userId);
    if (COMPANY_DIVISIONS.includes(input.division)) {
      if (!user.isPartner) {
        throw new ForbiddenError(
          'Company teams must be registered through a registration plan',
          'PLAN_REQUIRED',
        );
      }
    } else if (user.organizationType === 'INDUSTRY') {
      throw new ForbiddenError(
        'Company accounts cannot register university teams',
        'DIVISION_NOT_ALLOWED',
      );
    }
  }

  await assertDraftCapacity(db, userId);

  return insertDraftTeam(db, {
    ...input,
    editionYear: config.editionYear,
    captainUserId: userId,
    feeAmountLkr: divisionRule.feeAmountLkr,
  });
}

type RegistrationPlanEntry = (typeof REGISTRATION_PLANS)[number];

/** Plans are for company accounts; partners register their teams one by one. */
function assertPlanAccount(user: User): void {
  if (user.organizationType !== 'INDUSTRY') {
    throw new ForbiddenError(
      'Registration plans are only available to company accounts',
      'COMPANY_ACCOUNT_REQUIRED',
    );
  }
  if (user.isPartner) {
    throw new ForbiddenError(
      'Partner accounts register their teams individually',
      'PARTNER_ACCOUNT',
    );
  }
}

function assertPlanTeamCounts(plan: RegistrationPlanEntry, divisions: Team['division'][]): void {
  const mensTeams = divisions.filter((division) => division === 'MENS_INDUSTRY').length;
  const womensTeams = divisions.length - mensTeams;
  if (mensTeams !== plan.mensTeams || womensTeams !== plan.womensTeams) {
    throw new ValidationError('Teams do not match the selected registration plan', [
      {
        field: 'teams',
        issue: 'PLAN_TEAMS_MISMATCH',
        message: `${plan.code} requires ${plan.mensTeams} men's and ${plan.womensTeams} women's team(s), but you would have ${mensTeams} and ${womensTeams} including teams already registered`,
      },
    ]);
  }
}

/**
 * Registers a company on a plan, or upgrades it: the account's active company teams plus the new ones must match the plan.
 * Payments already made carry over, so an upgrade only costs the difference.
 */
export async function createPlanRegistration(
  userId: string,
  input: CreatePlanRegistrationBody,
): Promise<PlanRegistration> {
  const plan = REGISTRATION_PLANS.find((entry) => entry.code === input.plan)!;

  return withTransaction(async (tx) => {
    const user = await getUser(tx, userId);
    assertPlanAccount(user);

    const config = await getActiveEventConfig(tx);
    assertRegistrationWindowOpen(config);
    for (const team of input.teams) {
      getEnabledDivisionRule(config, team.division);
    }

    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`registration-plan:${companyKey(user)}`}))`,
    );

    const activeTeams = await tx
      .select()
      .from(teams)
      .where(
        and(
          eq(teams.editionYear, config.editionYear),
          inArray(teams.division, COMPANY_DIVISIONS),
          notInArray(teams.status, ['WITHDRAWN', 'REJECTED']),
        ),
      );
    const ownTeams = activeTeams.filter((team) => team.captainUserId === userId);
    const otherCaptainIds = activeTeams
      .map((team) => team.captainUserId)
      .filter((captainId) => captainId !== userId);

    const otherCaptains =
      otherCaptainIds.length > 0
        ? await tx.select().from(users).where(inArray(users.id, otherCaptainIds))
        : [];
    if (otherCaptains.some((captain) => isSameCompany(user, captain))) {
      throw new ConflictError(
        'Another account from your company has already registered teams',
        [{ field: 'plan', issue: 'COMPANY_ALREADY_REGISTERED' }],
        'COMPANY_ALREADY_REGISTERED',
      );
    }

    const hasBronze = ownTeams.some(
      (team) =>
        REGISTRATION_PLANS.find((entry) => entry.code === team.registrationPlan)
          ?.includesBronzePartnership,
    );
    if (hasBronze && !plan.includesBronzePartnership) {
      throw new ValidationError('Your registration already includes a Bronze Partnership', [
        {
          field: 'plan',
          issue: 'BRONZE_PLAN_REQUIRED',
          message: 'Choose a plan that includes the Bronze Partnership',
        },
      ]);
    }

    const allDivisions = [...ownTeams, ...input.teams].map((team) => team.division);
    assertPlanTeamCounts(plan, allDivisions);

    await assertDraftCapacity(tx, userId, input.teams.length);

    const registrationGroupId =
      ownTeams.find((team) => team.registrationGroupId)?.registrationGroupId ?? randomUUID();
    const fees = splitPlanFee(plan.totalFeeLkr, allDivisions.length);
    const planValues = {
      registrationGroupId,
      registrationPlan: plan.code,
      planTotalLkr: plan.totalFeeLkr,
    };

    for (const [index, team] of ownTeams.entries()) {
      await tx
        .update(teams)
        .set({ ...planValues, feeAmountLkr: fees[index]!, updatedAt: new Date() })
        .where(eq(teams.id, team.id));
    }

    // Sequential so the name check also catches duplicates within this request.
    const newTeamIds: string[] = [];
    for (const [index, team] of input.teams.entries()) {
      const createdTeam = await insertDraftTeam(tx, {
        ...team,
        ...planValues,
        organizationName: input.organizationName,
        editionYear: config.editionYear,
        captainUserId: userId,
        feeAmountLkr: fees[ownTeams.length + index]!,
      });
      newTeamIds.push(createdTeam.id);
    }

    if (ownTeams.length > 0) {
      const existingSlips = await tx
        .select()
        .from(paymentSlips)
        .where(
          and(
            inArray(
              paymentSlips.teamId,
              ownTeams.map((team) => team.id),
            ),
            ne(paymentSlips.status, 'REJECTED'),
          ),
        );
      const uniqueSlips = [...new Map(existingSlips.map((slip) => [slip.fileKey, slip])).values()];
      const carriedSlips = newTeamIds.flatMap((teamId) =>
        uniqueSlips.map(({ id: _id, ...slip }) => ({ ...slip, teamId })),
      );
      if (carriedSlips.length > 0) {
        await tx.insert(paymentSlips).values(carriedSlips);
      }
    }

    const planTeams: TeamWithDetails[] = [];
    for (const teamId of [...ownTeams.map((team) => team.id), ...newTeamIds]) {
      planTeams.push(await loadTeamDetails(teamId, tx));
    }

    return {
      registrationGroupId,
      plan: plan.code,
      totalFeeLkr: plan.totalFeeLkr,
      amountDueLkr: Math.max(
        0,
        plan.totalFeeLkr - (await getPlanPaidLkr(tx, registrationGroupId)),
      ),
      teams: planTeams,
    };
  });
}

export interface PlanChange extends PlanRegistration {
  /** Paid beyond the new plan's total, for example after moving to a smaller plan. */
  creditLkr: number;
  /** Teams left out of the new plan, now withdrawn. */
  withdrawnTeamIds: string[];
}

const CHANGE_DRAFT_STATUSES = new Set<Team['status']>(['DRAFT', 'CHANGES_REQUESTED']);

/**
 * Moves a company's registration to any other plan until one of its teams is approved: smaller, the same size
 * or larger, and between men's and women's teams. Teams left out are withdrawn and leave the registration.
 * Payments already made carry over to the teams that stay, so only the difference is due. When more is due and
 * every remaining team is already submitted, those teams go back to DRAFT so the captain can pay and resubmit.
 */
export async function changePlanRegistration(
  userId: string,
  input: ChangePlanRegistrationBody,
  ipAddress: string | null = null,
): Promise<PlanChange> {
  const plan = REGISTRATION_PLANS.find((entry) => entry.code === input.plan)!;

  return withTransaction(async (tx) => {
    const user = await getUser(tx, userId);
    assertPlanAccount(user);

    const config = await getActiveEventConfig(tx);
    assertRegistrationWindowOpen(config);
    for (const team of input.teams) {
      getEnabledDivisionRule(config, team.division);
    }

    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`registration-plan:${companyKey(user)}`}))`,
    );

    const ownTeams = await tx
      .select()
      .from(teams)
      .where(
        and(
          eq(teams.editionYear, config.editionYear),
          eq(teams.captainUserId, userId),
          inArray(teams.division, COMPANY_DIVISIONS),
          notInArray(teams.status, ['WITHDRAWN', 'REJECTED']),
        ),
      );
    if (ownTeams.length === 0) {
      throw new NotFoundError(
        'You have no registration to change; register on a plan instead',
        'NO_REGISTRATION',
      );
    }
    if (ownTeams.some((team) => team.status === 'APPROVED')) {
      throw new ConflictError(
        'Your registration has an approved team, so its plan can no longer be changed',
        [
          {
            field: 'plan',
            issue: 'PLAN_CHANGE_LOCKED',
            message: 'Contact the organisers to change an approved registration',
          },
        ],
        'PLAN_CHANGE_LOCKED',
      );
    }

    const ownIds = new Set(ownTeams.map((team) => team.id));
    const keepIds = new Set(input.keepTeamIds);
    if (
      keepIds.size !== input.keepTeamIds.length ||
      input.keepTeamIds.some((teamId) => !ownIds.has(teamId))
    ) {
      throw new ValidationError('Teams to keep must be teams of your current registration', [
        { field: 'keepTeamIds', issue: 'INVALID_KEEP_TEAMS' },
      ]);
    }
    const keptTeams = ownTeams.filter((team) => keepIds.has(team.id));
    const droppedTeams = ownTeams.filter((team) => !keepIds.has(team.id));

    const currentPlanCode = ownTeams.find((team) => team.registrationPlan)?.registrationPlan;
    if (currentPlanCode === plan.code && droppedTeams.length === 0 && input.teams.length === 0) {
      throw new ValidationError('Your registration is already on this plan', [
        { field: 'plan', issue: 'PLAN_UNCHANGED' },
      ]);
    }

    assertPlanTeamCounts(plan, [...keptTeams, ...input.teams].map((team) => team.division));

    // Payments so far: slips of the current teams and of teams that left the registration earlier.
    const groupIds = [
      ...new Set(
        ownTeams.flatMap((team) => (team.registrationGroupId ? [team.registrationGroupId] : [])),
      ),
    ];
    const registrationGroupId = groupIds[0] ?? randomUUID();
    const groupTeams =
      groupIds.length > 0
        ? await tx
            .select({ id: teams.id })
            .from(teams)
            .where(inArray(teams.registrationGroupId, groupIds))
        : [];
    const paymentTeamIds = [...new Set([...ownIds, ...groupTeams.map((team) => team.id)])];
    const existingSlips = await tx
      .select()
      .from(paymentSlips)
      .where(
        and(inArray(paymentSlips.teamId, paymentTeamIds), ne(paymentSlips.status, 'REJECTED')),
      );
    const uniqueSlips = [...new Map(existingSlips.map((slip) => [slip.fileKey, slip])).values()];
    const paidLkr = uniqueSlips.reduce((sum, slip) => sum + slip.paidAmountLkr, 0);

    const now = new Date();
    for (const team of droppedTeams) {
      await tx
        .update(teams)
        .set({
          status: 'WITHDRAWN',
          registrationGroupId: null,
          registrationPlan: null,
          planTotalLkr: null,
          updatedAt: now,
        })
        .where(eq(teams.id, team.id));
      await writeAuditLog(
        {
          actorUserId: userId,
          action: 'TEAM_WITHDRAWN',
          entityType: 'team',
          entityId: team.id,
          beforeState: { status: team.status, registrationPlan: team.registrationPlan },
          afterState: { status: 'WITHDRAWN', reason: 'PLAN_CHANGED', newPlan: plan.code },
          ipAddress,
        },
        tx,
      );
    }

    await assertDraftCapacity(tx, userId, input.teams.length);

    const fees = splitPlanFee(plan.totalFeeLkr, keptTeams.length + input.teams.length);
    const planValues = {
      registrationGroupId,
      registrationPlan: plan.code,
      planTotalLkr: plan.totalFeeLkr,
    };
    const amountDueLkr = Math.max(0, plan.totalFeeLkr - paidLkr);
    // Nothing left to upload a slip on: send the submitted teams back so the difference can be paid.
    const reopenSubmitted =
      amountDueLkr > 0 &&
      input.teams.length === 0 &&
      !keptTeams.some((team) => CHANGE_DRAFT_STATUSES.has(team.status));

    for (const [index, team] of keptTeams.entries()) {
      const reopen =
        reopenSubmitted && (team.status === 'PENDING_VERIFICATION' || team.status === 'WAITLISTED');
      await tx
        .update(teams)
        .set({
          ...planValues,
          feeAmountLkr: fees[index]!,
          ...(reopen ? { status: 'DRAFT' as const } : {}),
          updatedAt: now,
        })
        .where(eq(teams.id, team.id));
    }

    // Sequential so the name check also catches duplicates within this request.
    const newTeamIds: string[] = [];
    for (const [index, team] of input.teams.entries()) {
      const createdTeam = await insertDraftTeam(tx, {
        ...team,
        ...planValues,
        organizationName: ownTeams[0]!.organizationName,
        editionYear: config.editionYear,
        captainUserId: userId,
        feeAmountLkr: fees[keptTeams.length + index]!,
      });
      newTeamIds.push(createdTeam.id);
    }

    // Every remaining team carries each payment, so a dropped team's payment is not lost.
    const remainingTeamIds = [...keptTeams.map((team) => team.id), ...newTeamIds];
    const carriedSlips = remainingTeamIds.flatMap((teamId) => {
      const held = new Set(
        existingSlips.filter((slip) => slip.teamId === teamId).map((slip) => slip.fileKey),
      );
      return uniqueSlips
        .filter((slip) => !held.has(slip.fileKey))
        .map(({ id: _id, ...slip }) => ({ ...slip, teamId }));
    });
    if (carriedSlips.length > 0) {
      await tx.insert(paymentSlips).values(carriedSlips);
    }

    await writeAuditLog(
      {
        actorUserId: userId,
        action: 'REGISTRATION_PLAN_CHANGED',
        entityType: 'registration_group',
        entityId: registrationGroupId,
        beforeState: { plan: currentPlanCode ?? null, teamIds: ownTeams.map((team) => team.id) },
        afterState: { plan: plan.code, teamIds: remainingTeamIds, reopened: reopenSubmitted },
        ipAddress,
      },
      tx,
    );

    const planTeams: TeamWithDetails[] = [];
    for (const teamId of remainingTeamIds) {
      planTeams.push(await loadTeamDetails(teamId, tx));
    }

    return {
      registrationGroupId,
      plan: plan.code,
      totalFeeLkr: plan.totalFeeLkr,
      amountDueLkr,
      creditLkr: Math.max(0, paidLkr - plan.totalFeeLkr),
      withdrawnTeamIds: droppedTeams.map((team) => team.id),
      teams: planTeams,
    };
  });
}

/**
 * Retrieves team details, squad players, and payment slips for the owner or committee staff.
 */
export async function getTeamById(teamId: string, actor: TeamActor): Promise<TeamWithDetails> {
  const details = await loadTeamDetails(teamId, db);
  assertTeamAccess(details, actor, { allowReviewer: true });
  return details;
}

/**
 * Updates team metadata. Owners can edit in DRAFT or CHANGES_REQUESTED; ADMINs can edit any time.
 */
export async function updateTeam(
  teamId: string,
  userId: string,
  role: UserRole,
  input: UpdateTeamBody,
): Promise<TeamWithDetails> {
  return withTransaction(async (tx) => {
    const team = await getTeamForEdit(tx, teamId, { userId, role });
    const needsApproval = editNeedsApproval(team, role);

    if (
      input.teamName !== undefined &&
      input.teamName.toLowerCase() !== team.teamName.toLowerCase()
    ) {
      await assertTeamNameAvailable(tx, {
        editionYear: team.editionYear,
        division: team.division,
        teamName: input.teamName,
        excludeTeamId: team.id,
      });
    }

    const fields = [
      'teamName',
      'organizationName',
      'captainName',
      'captainEmail',
      'captainPhone',
      'viceCaptainPhone',
    ] as const;
    const provided = fields.filter((field) => input[field] !== undefined);
    if (provided.length === 0) {
      return loadTeamDetails(teamId, tx);
    }

    if (needsApproval) {
      // Saving the current value again takes that field back out of the request.
      const details = Object.fromEntries(
        Object.entries({
          ...team.pendingChanges?.details,
          ...Object.fromEntries(provided.map((field) => [field, input[field]])),
        }).filter(([field, value]) => value !== team[field as (typeof fields)[number]]),
      );
      await savePendingChanges(tx, team, {
        details: Object.keys(details).length > 0 ? details : undefined,
      });
      return loadTeamDetails(teamId, tx);
    }

    try {
      await tx
        .update(teams)
        .set({
          ...Object.fromEntries(provided.map((field) => [field, input[field]])),
          updatedAt: new Date(),
        })
        .where(eq(teams.id, teamId));
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw teamNameTakenError(input.teamName ?? team.teamName);
      }
      throw error;
    }
    if (role !== 'ADMIN') {
      // Edited directly again (changes were requested), so an older request no longer applies.
      await savePendingChanges(tx, team, { details: undefined });
    }

    return loadTeamDetails(teamId, tx);
  });
}

export function teamNameTakenError(teamName: string): ConflictError {
  return new ConflictError(
    `Team name "${teamName}" is already taken in this division`,
    [
      {
        field: 'teamName',
        issue: 'DUPLICATE_TEAM_NAME',
        message: 'A team with this name already exists in this division',
      },
    ],
    'DUPLICATE_TEAM_NAME',
  );
}

/** Loads a team under a lock shared with admins accepting its pending changes. */
export async function lockTeamForEdit(tx: TransactionDatabase, teamId: string): Promise<Team> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`team-edit:${teamId}`}))`);
  const [team] = await tx.select().from(teams).where(eq(teams.id, teamId)).limit(1);
  if (!team) {
    throw new NotFoundError('Team not found', 'TEAM_NOT_FOUND');
  }
  return team;
}

async function getTeamForEdit(
  tx: TransactionDatabase,
  teamId: string,
  actor: TeamActor,
): Promise<Team> {
  const team = await lockTeamForEdit(tx, teamId);
  assertTeamAccess(team, actor);
  return team;
}

/** True when the edit must wait for an admin; throws when the team can no longer be edited. */
function editNeedsApproval(team: Team, role: UserRole): boolean {
  if (role === 'ADMIN' || team.status === 'DRAFT' || team.status === 'CHANGES_REQUESTED') {
    return false;
  }
  if (CHANGE_REQUEST_STATUSES.has(team.status)) {
    return true;
  }
  throw new ForbiddenError(
    'This team can no longer be edited in its current status',
    'TEAM_NOT_EDITABLE',
  );
}

/** Replaces the given parts of a team's pending changes, clearing the request when nothing is left. */
async function savePendingChanges(
  tx: TransactionDatabase,
  team: Team,
  changes: Partial<Pick<PendingTeamChanges, 'details' | 'players'>>,
): Promise<PendingTeamChanges | null> {
  const merged = { ...team.pendingChanges, ...changes };
  const pendingChanges: PendingTeamChanges | null =
    merged.details || merged.players
      ? { details: merged.details, players: merged.players, requestedAt: new Date().toISOString() }
      : null;
  if (pendingChanges || team.pendingChanges) {
    await tx.update(teams).set({ pendingChanges }).where(eq(teams.id, team.id));
  }
  return pendingChanges;
}

/**
 * Replaces a team's squad after checking squad limits and cross-team player ID uniqueness. Once the team is
 * submitted, a captain's new squad waits for an admin to accept it and cannot be sent after the squad lock.
 */
export async function replaceSquad(
  teamId: string,
  userId: string,
  role: UserRole,
  playersInput: PlayerInput[],
): Promise<{ teamId: string; players: Player[]; pendingChanges: PendingTeamChanges | null }> {
  return withTransaction(async (tx) => {
    const team = await getTeamForEdit(tx, teamId, { userId, role });
    const needsApproval = editNeedsApproval(team, role);

    const config = await getEventConfigForEdition(tx, team.editionYear);
    if (needsApproval && config.squadLockAt && Date.now() >= config.squadLockAt.getTime()) {
      throw new ForbiddenError(
        'Squad editing is locked after the squad lock deadline',
        'SQUAD_LOCKED',
      );
    }

    const squad = await validateSquadForTeam(tx, team, config, playersInput);

    if (needsApproval) {
      const pendingChanges = await savePendingChanges(tx, team, { players: squad });
      const { teamPlayers } = await loadTeamRelations(teamId, tx);
      return { teamId, players: teamPlayers, pendingChanges };
    }

    const insertedPlayers = await writeSquad(tx, teamId, squad);
    const pendingChanges =
      role === 'ADMIN'
        ? team.pendingChanges
        : await savePendingChanges(tx, team, { players: undefined });

    return { teamId, players: insertedPlayers, pendingChanges };
  });
}

export async function validateSquadForTeam(
  tx: TransactionDatabase,
  team: Team,
  config: EventConfig,
  playersInput: Parameters<typeof validateSquadStructure>[0],
): Promise<NonNullable<PendingTeamChanges['players']>> {
  const normalizedPlayers = validateSquadStructure(
    playersInput,
    config.divisionsConfig?.[team.division] ?? { maxSquadSize: 8 },
  );
  await assertNoCrossTeamPlayerConflicts(tx, {
    teamId: team.id,
    editionYear: team.editionYear,
    division: team.division,
    normalizedPlayers,
  });
  return normalizedPlayers.map(({ index: _index, ...player }) => player);
}

export async function writeSquad(
  tx: TransactionDatabase,
  teamId: string,
  squad: NonNullable<PendingTeamChanges['players']>,
): Promise<Player[]> {
  await tx.delete(players).where(eq(players.teamId, teamId));
  const insertedPlayers = await tx
    .insert(players)
    .values(squad.map((player) => ({ ...player, teamId })))
    .returning();
  await tx.update(teams).set({ updatedAt: new Date() }).where(eq(teams.id, teamId));
  return insertedPlayers;
}

/**
 * Submits a team registration atomically under a division advisory lock. The squad and payment slip may still
 * be incomplete (an admin checks the payment before approving). Validates what is there,
 * transitions status to PENDING_VERIFICATION (or WAITLISTED), logs TEAM_SUBMITTED, and emails the captain.
 */
export async function submitTeam(
  teamId: string,
  userId: string,
  ipAddress: string | null,
  role: UserRole = 'CAPTAIN',
): Promise<TeamWithDetails> {
  const { updatedTeam, teamPlayers, teamSlips } = await withTransaction(async (tx) => {
    const [team] = await tx.select().from(teams).where(eq(teams.id, teamId)).limit(1);

    if (!team) {
      throw new NotFoundError('Team not found', 'TEAM_NOT_FOUND');
    }

    assertTeamAccess(team, { userId, role, ipAddress });

    if (team.status !== 'DRAFT' && team.status !== 'CHANGES_REQUESTED') {
      throw new ConflictError(
        'Team can only be submitted from DRAFT or CHANGES_REQUESTED status',
        [
          {
            field: 'status',
            issue: 'INVALID_TEAM_STATUS',
            message: `Cannot submit team while status is ${team.status}`,
          },
        ],
        'INVALID_TEAM_STATUS',
      );
    }

    const now = new Date();
    const config = await getEventConfigForEdition(tx, team.editionYear);
    // The committee can still complete a captain's draft after registration closes.
    if (role !== 'ADMIN') {
      assertRegistrationWindowOpen(config, now);
    }
    const divisionRule = getEnabledDivisionRule(config, team.division);

    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`${team.editionYear}:${team.division}`}))`,
    );

    const [squadRows, slipRows] = await Promise.all([
      tx
        .select()
        .from(players)
        .where(eq(players.teamId, teamId))
        .orderBy(desc(players.isCaptain), asc(players.isSubstitute), asc(players.createdAt)),
      tx
        .select()
        .from(paymentSlips)
        .where(eq(paymentSlips.teamId, teamId))
        .orderBy(desc(paymentSlips.createdAt)),
    ]);

    const normalizedPlayers = validateSquadStructure(squadRows, divisionRule);

    await assertNoCrossTeamPlayerConflicts(tx, {
      teamId: team.id,
      editionYear: team.editionYear,
      division: team.division,
      normalizedPlayers,
    });

    const [capacityRow] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(teams)
      .where(
        and(
          eq(teams.editionYear, team.editionYear),
          eq(teams.division, team.division),
          inArray(teams.status, ['APPROVED', 'PENDING_VERIFICATION']),
          ne(teams.id, team.id),
        ),
      );

    const occupiedSlots = capacityRow?.count ?? 0;
    let nextStatus: Team['status'] = 'PENDING_VERIFICATION';

    if (occupiedSlots >= divisionRule.maxTeams) {
      if (divisionRule.allowWaitlist === true) {
        nextStatus = 'WAITLISTED';
      } else {
        throw new ConflictError(
          'This division has reached maximum team capacity',
          [
            {
              field: 'division',
              issue: 'DIVISION_FULL',
              message: 'Maximum team capacity reached for this division',
            },
          ],
          'DIVISION_FULL',
        );
      }
    }

    const [savedTeam] = await tx
      .update(teams)
      .set({
        status: nextStatus,
        submittedAt: now,
        updatedAt: now,
      })
      .where(eq(teams.id, teamId))
      .returning();

    if (!savedTeam) {
      throw new Error('Failed to update submitted team status');
    }

    await writeAuditLog(
      {
        actorUserId: userId,
        action: 'TEAM_SUBMITTED',
        entityType: 'team',
        entityId: team.id,
        beforeState: { status: team.status },
        afterState: {
          status: nextStatus,
          submittedAt: now.toISOString(),
          playerCount: squadRows.length,
        },
        ipAddress,
      },
      tx,
    );

    return {
      updatedTeam: savedTeam,
      teamPlayers: squadRows,
      teamSlips: slipRows,
    };
  });

  try {
    await sendTeamSubmittedEmail({
      to: updatedTeam.captainEmail,
      captainName: updatedTeam.captainName,
      teamName: updatedTeam.teamName,
      division: updatedTeam.division,
    });
  } catch {
    // Email delivery failures must not roll back a committed registration submission
  }

  return {
    ...updatedTeam,
    players: teamPlayers,
    paymentSlips: teamSlips.map(toPublicPaymentSlip),
  };
}

/**
 * Lists published, non-expired announcements targeted at CAPTAINS or ALL, ordered by pinned state and recency.
 */
export async function listTeamAnnouncements(): Promise<PublicAnnouncement[]> {
  const now = new Date();

  const rows = await db
    .select()
    .from(announcements)
    .where(buildActiveAnnouncementWhere(now, ['CAPTAINS', 'ALL']))
    .orderBy(
      desc(announcements.isPinned),
      desc(announcements.publishedAt),
      desc(announcements.createdAt),
    );

  return rows.map(mapToPublicAnnouncement);
}

/**
 * Withdraws a team registration, releasing its partial unique name and division slot and writing a TEAM_WITHDRAWN audit log.
 * Owners can withdraw DRAFT, CHANGES_REQUESTED, WAITLISTED, or PENDING_VERIFICATION teams; ADMINs can withdraw any non-withdrawn team.
 */
export async function withdrawTeam(teamId: string, actor: TeamActor): Promise<TeamWithDetails> {
  return withTransaction(async (tx) => {
    const [team] = await tx.select().from(teams).where(eq(teams.id, teamId)).limit(1);

    if (!team) {
      throw new NotFoundError('Team not found', 'TEAM_NOT_FOUND');
    }

    assertTeamAccess(team, actor);

    const canWithdraw =
      team.status !== 'WITHDRAWN' &&
      (actor.role === 'ADMIN' || CAPTAIN_WITHDRAWABLE_STATUSES.has(team.status));

    if (!canWithdraw) {
      throw new ConflictError(
        `Team in status ${team.status} cannot be withdrawn`,
        [
          {
            field: 'status',
            issue: 'INVALID_TEAM_STATE',
            message: `Cannot withdraw team while status is ${team.status}`,
          },
        ],
        'INVALID_TEAM_STATE',
      );
    }

    const now = new Date();
    const [savedTeam] = await tx
      .update(teams)
      .set({
        status: 'WITHDRAWN',
        updatedAt: now,
      })
      .where(eq(teams.id, teamId))
      .returning();

    if (!savedTeam) {
      throw new Error('Failed to update withdrawn team status');
    }

    await writeAuditLog(
      {
        actorUserId: actor.userId,
        action: 'TEAM_WITHDRAWN',
        entityType: 'team',
        entityId: team.id,
        beforeState: { status: team.status },
        afterState: { status: 'WITHDRAWN' },
        ipAddress: actor.ipAddress ?? null,
      },
      tx,
    );

    const { teamPlayers, teamSlips } = await loadTeamRelations(teamId, tx);

    return {
      ...savedTeam,
      players: teamPlayers,
      paymentSlips: teamSlips.map(toPublicPaymentSlip),
    };
  });
}
