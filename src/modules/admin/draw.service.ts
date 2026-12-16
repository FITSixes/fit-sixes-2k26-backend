import { randomInt } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import {
  db,
  withTransaction,
  type Database,
  type TransactionDatabase,
} from '../../db/index.js';
import {
  drawMatches,
  teams,
  type DivisionKey,
  type DrawMatch,
  type Team,
} from '../../db/schema/index.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { writeAuditLog } from '../../services/audit.service.js';
import { getActiveEventConfig } from '../teams/teams.service.js';
import { toAuditSnapshot, type AdminActorContext } from './admin.utils.js';

export type DrawTeam = Pick<Team, 'id' | 'teamName' | 'organizationName' | 'division'>;

export interface DrawMatchResult {
  id: string;
  division: DivisionKey;
  teamA: DrawTeam;
  teamB: DrawTeam;
  createdAt: Date;
}

export interface DrawState {
  /** Approved teams that have no opponent yet. */
  undrawnTeams: DrawTeam[];
  matches: DrawMatchResult[];
}

function toDrawTeam(team: Team): DrawTeam {
  return {
    id: team.id,
    teamName: team.teamName,
    organizationName: team.organizationName,
    division: team.division,
  };
}

async function loadDraw(
  client: Database | TransactionDatabase,
): Promise<{ editionYear: number; allTeams: Team[]; matches: DrawMatch[]; undrawn: Team[] }> {
  const { editionYear } = await getActiveEventConfig(client);
  const allTeams = await client
    .select()
    .from(teams)
    .where(eq(teams.editionYear, editionYear))
    .orderBy(asc(teams.teamName));
  const matches = await client
    .select()
    .from(drawMatches)
    .where(eq(drawMatches.editionYear, editionYear))
    .orderBy(asc(drawMatches.createdAt));

  const drawnIds = new Set(matches.flatMap((match) => [match.teamAId, match.teamBId]));
  return {
    editionYear,
    allTeams,
    matches,
    undrawn: allTeams.filter((team) => team.status === 'APPROVED' && !drawnIds.has(team.id)),
  };
}

export async function getDraw(): Promise<DrawState> {
  const { allTeams, matches, undrawn } = await loadDraw(db);
  const teamsById = new Map(allTeams.map((team) => [team.id, team]));

  return {
    undrawnTeams: undrawn.map(toDrawTeam),
    matches: matches.flatMap((match) => {
      const teamA = teamsById.get(match.teamAId);
      const teamB = teamsById.get(match.teamBId);
      if (!teamA || !teamB) return [];
      return [
        {
          id: match.id,
          division: match.division,
          teamA: toDrawTeam(teamA),
          teamB: toDrawTeam(teamB),
          createdAt: match.createdAt,
        },
      ];
    }),
  };
}

/**
 * Draws a random opponent from the same division for the selected team and saves the pair.
 * The pick is made here, not in the browser, so the wheel only shows a result that is already final.
 */
export async function drawOpponent(
  teamId: string,
  actor: AdminActorContext,
): Promise<DrawMatchResult> {
  return withTransaction(async (tx) => {
    // One draw at a time, so a team can never end up in two matches.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('team-draw'))`);
    const { editionYear, allTeams, undrawn } = await loadDraw(tx);

    const team = allTeams.find((candidate) => candidate.id === teamId);
    if (!team) {
      throw new NotFoundError('Team not found', 'TEAM_NOT_FOUND');
    }
    if (team.status !== 'APPROVED') {
      throw new ConflictError('Only approved teams can be drawn', undefined, 'TEAM_NOT_APPROVED');
    }
    if (!undrawn.some((candidate) => candidate.id === teamId)) {
      throw new ConflictError('This team already has an opponent', undefined, 'TEAM_ALREADY_DRAWN');
    }

    const opponents = undrawn.filter(
      (candidate) => candidate.id !== teamId && candidate.division === team.division,
    );
    const opponent = opponents.length > 0 ? opponents[randomInt(opponents.length)] : undefined;
    if (!opponent) {
      throw new ConflictError(
        'There are no teams left to draw in this division',
        undefined,
        'NO_OPPONENTS_LEFT',
      );
    }

    const [match] = await tx
      .insert(drawMatches)
      .values({
        editionYear,
        division: team.division,
        teamAId: team.id,
        teamBId: opponent.id,
        drawnBy: actor.actorUserId,
      })
      .returning();
    if (!match) {
      throw new Error('Failed to save the draw');
    }

    await writeAuditLog(
      {
        actorUserId: actor.actorUserId,
        action: 'DRAW_MATCH_CREATED',
        entityType: 'draw_match',
        entityId: match.id,
        afterState: {
          ...toAuditSnapshot(match),
          teamAName: team.teamName,
          teamBName: opponent.teamName,
        },
        ipAddress: actor.ipAddress,
      },
      tx,
    );

    return {
      id: match.id,
      division: match.division,
      teamA: toDrawTeam(team),
      teamB: toDrawTeam(opponent),
      createdAt: match.createdAt,
    };
  });
}

/** Removes one drawn pair, so both teams can be drawn again. */
export async function undoDrawMatch(matchId: string, actor: AdminActorContext): Promise<void> {
  await withTransaction(async (tx) => {
    const [deleted] = await tx.delete(drawMatches).where(eq(drawMatches.id, matchId)).returning();
    if (!deleted) {
      throw new NotFoundError('Drawn match not found', 'DRAW_MATCH_NOT_FOUND');
    }
    await writeDeletedAudit([deleted], actor, tx);
  });
}

/** Removes every drawn pair of a division, to start its draw again. */
export async function resetDraw(
  division: DivisionKey,
  actor: AdminActorContext,
): Promise<void> {
  await withTransaction(async (tx) => {
    const { editionYear } = await getActiveEventConfig(tx);
    const deleted = await tx
      .delete(drawMatches)
      .where(and(eq(drawMatches.editionYear, editionYear), eq(drawMatches.division, division)))
      .returning();
    await writeDeletedAudit(deleted, actor, tx);
  });
}

async function writeDeletedAudit(
  deleted: DrawMatch[],
  actor: AdminActorContext,
  tx: TransactionDatabase,
): Promise<void> {
  for (const match of deleted) {
    await writeAuditLog(
      {
        actorUserId: actor.actorUserId,
        action: 'DRAW_MATCH_DELETED',
        entityType: 'draw_match',
        entityId: match.id,
        beforeState: toAuditSnapshot(match),
        ipAddress: actor.ipAddress,
      },
      tx,
    );
  }
}
