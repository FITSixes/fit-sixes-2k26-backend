import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from 'drizzle-orm';
import { db, withTransaction, type TransactionDatabase } from '../../db/index.js';
import {
  eventConfigs,
  paymentSlips,
  players,
  teams,
  users,
  type DivisionKey,
  type DivisionRuleConfig,
  type PaymentSlip,
  type Player,
  type Team,
} from '../../db/schema/index.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { paginatedQuery, parsePagination, parseSortOrder } from '../../lib/pagination.js';
import type { PaginationMeta } from '../../lib/response.js';
import { writeAuditLog } from '../../services/audit.service.js';
import {
  sendTeamApprovedEmail,
  sendTeamChangesRequestedEmail,
  sendTeamRejectedEmail,
} from '../../services/email.service.js';
import {
  triggerRevalidation,
  type RevalidationLogger,
} from '../../services/revalidation.service.js';
import {
  assertTeamNameAvailable,
  getActiveEventConfig,
  getEventConfigForEdition,
  getPlanPaidLkr,
  isUniqueViolation,
  lockTeamForEdit,
  teamNameTakenError,
  validateSquadForTeam,
  writeSquad,
} from '../teams/teams.service.js';
import type { CreateTeamBody } from '../teams/teams.schemas.js';
import type { AdminTeamsQuery, ReviewTeamBody, ReviewTeamChangesBody } from './admin.schemas.js';
import { normalizeAuditIp, toAuditSnapshot, type AdminActorContext } from './admin.utils.js';

export interface AdminPaymentSlipSummary {
  id: string;
  status: PaymentSlip['status'];
  referenceNumber: string;
  paidAmountLkr: number;
  createdAt: Date;
}

export interface AdminTeamListItem extends Team {
  playerCount: number;
  latestPaymentSlip: AdminPaymentSlipSummary | null;
}

export interface AdminTeamDetail extends Team {
  players: Player[];
  paymentSlips: PaymentSlip[];
}

export interface ReviewTeamResult extends Team {
  paymentSlip: PaymentSlip | null;
}

const TEAM_SORT_FIELDS = [
  'createdAt',
  'submittedAt',
  'updatedAt',
  'teamName',
  'status',
] as const;

const TEAM_SORT_COLUMNS = {
  createdAt: teams.createdAt,
  submittedAt: teams.submittedAt,
  updatedAt: teams.updatedAt,
  teamName: teams.teamName,
  status: teams.status,
} as const;

const REVIEWABLE_TEAM_STATUSES = new Set<Team['status']>([
  'PENDING_VERIFICATION',
  'WAITLISTED',
  'CHANGES_REQUESTED',
]);

const DIVISION_CODE_MAP: Record<DivisionKey, string> = {
  MENS_INDUSTRY: 'MI',
  WOMENS_INDUSTRY: 'WI',
  MENS_UNIVERSITY: 'MU',
  WOMENS_UNIVERSITY: 'WU',
};

function toSlipSummary(slip: PaymentSlip): AdminPaymentSlipSummary {
  return {
    id: slip.id,
    status: slip.status,
    referenceNumber: slip.referenceNumber,
    paidAmountLkr: slip.paidAmountLkr,
    createdAt: slip.createdAt,
  };
}

function sortSlipsNewestFirst(slips: PaymentSlip[]): PaymentSlip[] {
  return [...slips].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

function generateNextRegistrationCode(
  editionYear: number,
  division: DivisionKey,
  existingCodes: Array<string | null>,
): string {
  const divCode = DIVISION_CODE_MAP[division];
  const prefix = `FS${String(editionYear).slice(-2)}-${divCode}-`;
  const codePattern = new RegExp(`^${prefix}(\\d+)$`);
  let maxSeq = 0;

  for (const code of existingCodes) {
    if (!code) continue;
    const match = code.match(codePattern);
    if (match?.[1]) {
      const seq = Number.parseInt(match[1], 10);
      if (Number.isFinite(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }

  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

/**
 * Checks that the division has room for one more approved team, and returns the next code for it.
 * Call it under the division lock.
 */
async function getNextApprovedCode(
  tx: TransactionDatabase,
  { editionYear, division }: Pick<Team, 'editionYear' | 'division'>,
  divisionRule: DivisionRuleConfig | undefined,
): Promise<string> {
  const divisionTeams = await tx
    .select({
      status: teams.status,
      registrationCode: teams.registrationCode,
    })
    .from(teams)
    .where(and(eq(teams.editionYear, editionYear), eq(teams.division, division)));

  const approvedCount = divisionTeams.filter((row) => row.status === 'APPROVED').length;
  if (divisionRule && approvedCount >= divisionRule.maxTeams) {
    throw new ConflictError(
      `Division ${division} has reached its maximum capacity of ${divisionRule.maxTeams} approved teams`,
      [
        {
          field: 'division',
          issue: 'DIVISION_FULL',
          message: `Maximum approved teams (${divisionRule.maxTeams}) reached for ${division}`,
        },
      ],
      'DIVISION_FULL',
    );
  }

  return generateNextRegistrationCode(
    editionYear,
    division,
    divisionTeams.map((row) => row.registrationCode),
  );
}

async function lockDivision(
  tx: TransactionDatabase,
  { editionYear, division }: Pick<Team, 'editionYear' | 'division'>,
): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`${editionYear}:${division}`}))`);
}

/**
 * Adds a team for the committee, also after registration closed. It is approved at once; the squad
 * and payment slip can follow later. The team belongs to the captain's verified account, or to the
 * admin when the captain has none. Nobody is emailed.
 */
export async function createAdminTeam(
  input: CreateTeamBody,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<AdminTeamDetail> {
  const team = await withTransaction(async (tx) => {
    const config = await getActiveEventConfig(tx);
    const divisionRule = config.divisionsConfig?.[input.division];
    const place = { editionYear: config.editionYear, division: input.division };

    await lockDivision(tx, place);
    await assertTeamNameAvailable(tx, { ...place, teamName: input.teamName });
    const registrationCode = await getNextApprovedCode(tx, place, divisionRule);

    const [captain] = await tx
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(sql`lower(${users.email})`, input.captainEmail),
          isNotNull(users.emailVerifiedAt),
          eq(users.isActive, true),
        ),
      )
      .limit(1);

    const now = new Date();
    let created: Team | undefined;
    try {
      [created] = await tx
        .insert(teams)
        .values({
          ...input,
          ...place,
          captainUserId: captain?.id ?? actor.actorUserId,
          feeAmountLkr: divisionRule?.feeAmountLkr ?? 0,
          status: 'APPROVED',
          registrationCode,
          submittedAt: now,
          reviewedBy: actor.actorUserId,
          reviewedAt: now,
        })
        .returning();
    } catch (error) {
      if (isUniqueViolation(error)) throw teamNameTakenError(input.teamName);
      throw error;
    }
    if (!created) {
      throw new Error('Failed to create team record');
    }

    await writeAuditLog(
      {
        actorUserId: actor.actorUserId,
        action: 'TEAM_ADDED_BY_ADMIN',
        entityType: 'team',
        entityId: created.id,
        afterState: toAuditSnapshot(created),
        ipAddress: normalizeAuditIp(actor.ipAddress),
      },
      tx,
    );
    return created;
  });

  await triggerRevalidation(['landing', 'stats'], { logger });
  return { ...team, players: [], paymentSlips: [] };
}

/**
 * Returns a paginated verification queue of teams with player counts and latest slip summaries.
 */
export async function listAdminTeams(
  query: AdminTeamsQuery,
): Promise<{ items: AdminTeamListItem[]; pagination: PaginationMeta }> {
  const conditions: SQL[] = [];

  if (query.status !== undefined) {
    conditions.push(eq(teams.status, query.status));
  }
  if (query.division !== undefined) {
    conditions.push(eq(teams.division, query.division));
  }
  if (query.editionYear !== undefined) {
    conditions.push(eq(teams.editionYear, query.editionYear));
  }
  if (query.hasPendingChanges !== undefined) {
    conditions.push(
      query.hasPendingChanges ? isNotNull(teams.pendingChanges) : isNull(teams.pendingChanges),
    );
  }
  if (query.search !== undefined) {
    const pattern = `%${query.search}%`;
    const searchCondition = or(
      ilike(teams.teamName, pattern),
      ilike(teams.organizationName, pattern),
      ilike(teams.registrationCode, pattern),
    );
    if (searchCondition) {
      conditions.push(searchCondition);
    }
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const { page, limit } = parsePagination({ page: query.page, limit: query.limit });
  const { field, direction } = parseSortOrder(query.sort, TEAM_SORT_FIELDS, 'createdAt', 'desc');
  const sortColumn = TEAM_SORT_COLUMNS[field];
  const primaryOrder = direction === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const result = await paginatedQuery({
    page,
    limit,
    fetchItems: ({ limit: pageLimit, offset }) =>
      db
        .select()
        .from(teams)
        .where(whereClause)
        .orderBy(primaryOrder, desc(teams.createdAt))
        .limit(pageLimit)
        .offset(offset),
    fetchCount: async () => {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(teams)
        .where(whereClause);
      return row?.count ?? 0;
    },
  });

  if (result.items.length === 0) {
    return {
      items: [],
      pagination: result.pagination,
    };
  }

  const teamIds = result.items.map((team) => team.id);
  const [playerRows, slipRows] = await Promise.all([
    db.select().from(players).where(inArray(players.teamId, teamIds)),
    db
      .select()
      .from(paymentSlips)
      .where(inArray(paymentSlips.teamId, teamIds))
      .orderBy(desc(paymentSlips.createdAt)),
  ]);

  const playerCountByTeam = new Map<string, number>();
  for (const player of playerRows) {
    playerCountByTeam.set(player.teamId, (playerCountByTeam.get(player.teamId) ?? 0) + 1);
  }

  const latestSlipByTeam = new Map<string, PaymentSlip>();
  for (const slip of sortSlipsNewestFirst(slipRows)) {
    if (!latestSlipByTeam.has(slip.teamId)) {
      latestSlipByTeam.set(slip.teamId, slip);
    }
  }

  const items: AdminTeamListItem[] = result.items.map((team) => {
    const latestSlip = latestSlipByTeam.get(team.id);
    return {
      ...team,
      playerCount: playerCountByTeam.get(team.id) ?? 0,
      latestPaymentSlip: latestSlip ? toSlipSummary(latestSlip) : null,
    };
  });

  return {
    items,
    pagination: result.pagination,
  };
}

/**
 * Returns full team metadata, squad roster, and payment slip history ordered newest first.
 */
export async function getAdminTeamDetail(teamId: string): Promise<AdminTeamDetail> {
  const [team] = await db.select().from(teams).where(eq(teams.id, teamId)).limit(1);

  if (!team) {
    throw new NotFoundError('Team not found');
  }

  const [teamPlayers, teamSlips] = await Promise.all([
    db
      .select()
      .from(players)
      .where(eq(players.teamId, teamId))
      .orderBy(desc(players.isCaptain), asc(players.isSubstitute), asc(players.createdAt)),
    db
      .select()
      .from(paymentSlips)
      .where(eq(paymentSlips.teamId, teamId))
      .orderBy(desc(paymentSlips.createdAt)),
  ]);

  return {
    ...team,
    players: teamPlayers,
    paymentSlips: sortSlipsNewestFirst(teamSlips),
  };
}

/**
 * Executes a committee review decision (APPROVE, REQUEST_CHANGES, REJECT, WAITLIST)
 * atomically inside a transaction, records audit logs, and dispatches notifications.
 */
export async function reviewTeam(
  teamId: string,
  input: ReviewTeamBody,
  actor: AdminActorContext,
  logger?: RevalidationLogger,
): Promise<ReviewTeamResult> {
  const auditIp = normalizeAuditIp(actor.ipAddress);

  const txOutcome = await withTransaction(async (tx) => {
    const [initialTeam] = await tx.select().from(teams).where(eq(teams.id, teamId)).limit(1);
    if (!initialTeam) {
      throw new NotFoundError('Team not found');
    }

    if (input.decision === 'APPROVE') {
      await lockDivision(tx, initialTeam);
    }

    // Re-read inside transaction (and after advisory lock on APPROVE) so concurrent reviews observe latest status.
    const [team] = await tx.select().from(teams).where(eq(teams.id, teamId)).limit(1);
    if (!team) {
      throw new NotFoundError('Team not found');
    }

    if (!REVIEWABLE_TEAM_STATUSES.has(team.status)) {
      throw new ConflictError(
        `Team in status ${team.status} cannot be reviewed`,
        [
          {
            field: 'status',
            issue: 'INVALID_TEAM_STATE',
            message: `Cannot review a team with status ${team.status}`,
          },
        ],
        'INVALID_TEAM_STATE',
      );
    }

    const teamSlips = sortSlipsNewestFirst(
      await tx
        .select()
        .from(paymentSlips)
        .where(eq(paymentSlips.teamId, teamId))
        .orderBy(desc(paymentSlips.createdAt)),
    );

    const targetSlip = input.slipId
      ? teamSlips.find((slip) => slip.id === input.slipId)
      : teamSlips[0];

    if (input.slipId && !targetSlip) {
      throw new NotFoundError('Payment slip not found for this team', 'PAYMENT_SLIP_NOT_FOUND');
    }

    const now = new Date();
    const notes = input.notes ?? null;

    if (input.decision === 'APPROVE') {
      if (!targetSlip) {
        throw new ConflictError(
          'A payment slip is required to approve a team',
          [
            {
              field: 'slipId',
              issue: 'PAYMENT_SLIP_REQUIRED',
              message: 'Cannot approve a team without a payment slip',
            },
          ],
          'PAYMENT_SLIP_REQUIRED',
        );
      }

      if (team.registrationGroupId && team.planTotalLkr) {
        const paidLkr = await getPlanPaidLkr(tx, team.registrationGroupId);
        if (paidLkr < team.planTotalLkr) {
          throw new ConflictError(
            'Payment slips do not cover the full plan price',
            [
              {
                field: 'slipId',
                issue: 'PLAN_PAYMENT_INCOMPLETE',
                message: `LKR ${paidLkr} of LKR ${team.planTotalLkr} paid`,
              },
            ],
            'PLAN_PAYMENT_INCOMPLETE',
          );
        }
      }

      const [activeConfig] = await tx
        .select()
        .from(eventConfigs)
        .where(eq(eventConfigs.isActive, true))
        .limit(1);

      const nextCode = await getNextApprovedCode(
        tx,
        team,
        activeConfig?.divisionsConfig?.[team.division],
      );
      const registrationCode = team.registrationCode ?? nextCode;

      const [updatedSlip] = await tx
        .update(paymentSlips)
        .set({
          status: 'VERIFIED',
          reviewerNotes: notes,
          reviewedBy: actor.actorUserId,
          reviewedAt: now,
        })
        .where(eq(paymentSlips.id, targetSlip.id))
        .returning();

      const [updatedTeam] = await tx
        .update(teams)
        .set({
          status: 'APPROVED',
          registrationCode,
          reviewNotes: notes,
          reviewedBy: actor.actorUserId,
          reviewedAt: now,
          updatedAt: now,
        })
        .where(eq(teams.id, team.id))
        .returning();

      if (!updatedTeam) {
        throw new NotFoundError('Team not found');
      }

      await writeAuditLog(
        {
          actorUserId: actor.actorUserId,
          action: 'TEAM_APPROVED',
          entityType: 'team',
          entityId: team.id,
          beforeState: toAuditSnapshot(team),
          afterState: toAuditSnapshot(updatedTeam),
          ipAddress: auditIp,
        },
        tx,
      );

      await writeAuditLog(
        {
          actorUserId: actor.actorUserId,
          action: 'SLIP_VERIFIED',
          entityType: 'payment_slip',
          entityId: targetSlip.id,
          beforeState: toAuditSnapshot(targetSlip),
          afterState: toAuditSnapshot(updatedSlip ?? targetSlip),
          ipAddress: auditIp,
        },
        tx,
      );

      return {
        decision: input.decision,
        team: updatedTeam,
        slip: updatedSlip ?? targetSlip,
      };
    }

    if (input.decision === 'REQUEST_CHANGES' || input.decision === 'REJECT') {
      let updatedSlip: PaymentSlip | undefined;
      if (targetSlip) {
        [updatedSlip] = await tx
          .update(paymentSlips)
          .set({
            status: 'REJECTED',
            reviewerNotes: notes,
            reviewedBy: actor.actorUserId,
            reviewedAt: now,
          })
          .where(eq(paymentSlips.id, targetSlip.id))
          .returning();
      }

      const nextStatus = input.decision === 'REQUEST_CHANGES' ? 'CHANGES_REQUESTED' : 'REJECTED';
      const auditAction =
        input.decision === 'REQUEST_CHANGES' ? 'TEAM_CHANGES_REQUESTED' : 'TEAM_REJECTED';

      const [updatedTeam] = await tx
        .update(teams)
        .set({
          status: nextStatus,
          reviewNotes: notes,
          reviewedBy: actor.actorUserId,
          reviewedAt: now,
          updatedAt: now,
        })
        .where(eq(teams.id, team.id))
        .returning();

      if (!updatedTeam) {
        throw new NotFoundError('Team not found');
      }

      await writeAuditLog(
        {
          actorUserId: actor.actorUserId,
          action: auditAction,
          entityType: 'team',
          entityId: team.id,
          beforeState: toAuditSnapshot(team),
          afterState: toAuditSnapshot(updatedTeam),
          ipAddress: auditIp,
        },
        tx,
      );

      return {
        decision: input.decision,
        team: updatedTeam,
        slip: updatedSlip ?? targetSlip ?? null,
      };
    }

    // WAITLIST
    const [updatedTeam] = await tx
      .update(teams)
      .set({
        status: 'WAITLISTED',
        reviewNotes: notes,
        reviewedBy: actor.actorUserId,
        reviewedAt: now,
        updatedAt: now,
      })
      .where(eq(teams.id, team.id))
      .returning();

    if (!updatedTeam) {
      throw new NotFoundError('Team not found');
    }

    await writeAuditLog(
      {
        actorUserId: actor.actorUserId,
        action: 'TEAM_WAITLISTED',
        entityType: 'team',
        entityId: team.id,
        beforeState: toAuditSnapshot(team),
        afterState: toAuditSnapshot(updatedTeam),
        ipAddress: auditIp,
      },
      tx,
    );

    return {
      decision: input.decision,
      team: updatedTeam,
      slip: targetSlip ?? null,
    };
  });

  if (txOutcome.decision === 'APPROVE') {
    await triggerRevalidation(['landing', 'stats'], { logger });
    await sendTeamApprovedEmail({
      to: txOutcome.team.captainEmail,
      captainName: txOutcome.team.captainName,
      teamName: txOutcome.team.teamName,
      division: txOutcome.team.division,
      registrationCode: txOutcome.team.registrationCode!,
    });
  } else if (txOutcome.decision === 'REQUEST_CHANGES') {
    await sendTeamChangesRequestedEmail({
      to: txOutcome.team.captainEmail,
      captainName: txOutcome.team.captainName,
      teamName: txOutcome.team.teamName,
      division: txOutcome.team.division,
      notes: input.notes!,
    });
  } else if (txOutcome.decision === 'REJECT') {
    await sendTeamRejectedEmail({
      to: txOutcome.team.captainEmail,
      captainName: txOutcome.team.captainName,
      teamName: txOutcome.team.teamName,
      division: txOutcome.team.division,
      notes: input.notes!,
    });
  }

  return {
    ...txOutcome.team,
    paymentSlip: txOutcome.slip,
  };
}

/**
 * Accepts or declines a captain's edits to a submitted team. Accepting applies them to the team;
 * declining drops them and shows the notes to the captain.
 */
export async function reviewTeamChanges(
  teamId: string,
  input: ReviewTeamChangesBody,
  actor: AdminActorContext,
): Promise<AdminTeamDetail> {
  await withTransaction(async (tx) => {
    const team = await lockTeamForEdit(tx, teamId);
    const changes = team.pendingChanges;

    if (!changes || changes.requestedAt !== input.requestedAt) {
      throw new ConflictError(
        'These changes were updated or already reviewed. Reload the team and check again.',
        undefined,
        'PENDING_CHANGES_OUTDATED',
      );
    }
    if (team.status === 'WITHDRAWN' || team.status === 'REJECTED') {
      throw new ConflictError(
        `Changes to a team in status ${team.status} cannot be reviewed`,
        undefined,
        'INVALID_TEAM_STATE',
      );
    }

    const accepted = input.decision === 'ACCEPT';
    const currentPlayers = await tx.select().from(players).where(eq(players.teamId, teamId));

    if (accepted && changes.details?.teamName) {
      await assertTeamNameAvailable(tx, {
        editionYear: team.editionYear,
        division: team.division,
        teamName: changes.details.teamName,
        excludeTeamId: team.id,
      });
    }
    if (accepted && changes.players) {
      const config = await getEventConfigForEdition(tx, team.editionYear);
      const squad = await validateSquadForTeam(
        tx,
        team,
        config,
        changes.players.map((player) => ({
          ...player,
          isCaptain: player.isCaptain ?? false,
          isSubstitute: player.isSubstitute ?? false,
        })),
      );
      await writeSquad(tx, teamId, squad);
    }

    try {
      await tx
        .update(teams)
        .set({
          ...(accepted ? changes.details : {}),
          pendingChanges: null,
          reviewNotes: input.notes || null,
          updatedAt: new Date(),
        })
        .where(eq(teams.id, teamId));
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw teamNameTakenError(changes.details?.teamName ?? team.teamName);
      }
      throw error;
    }

    await writeAuditLog(
      {
        actorUserId: actor.actorUserId,
        action: accepted ? 'TEAM_EDIT_ACCEPTED' : 'TEAM_EDIT_DECLINED',
        entityType: 'team',
        entityId: teamId,
        beforeState: { ...toAuditSnapshot(team), players: currentPlayers },
        afterState: { changes, notes: input.notes ?? null },
        ipAddress: normalizeAuditIp(actor.ipAddress),
      },
      tx,
    );
  });

  return getAdminTeamDetail(teamId);
}
