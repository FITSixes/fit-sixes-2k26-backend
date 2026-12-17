import { randomInt } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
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

export type DrawCategory = 'MENS' | 'WOMENS';

/** Company and university teams play each other, so only men's and women's draws are separate. */
const CATEGORY_DIVISIONS: Record<DrawCategory, DivisionKey[]> = {
  MENS: ['MENS_INDUSTRY', 'MENS_UNIVERSITY'],
  WOMENS: ['WOMENS_INDUSTRY', 'WOMENS_UNIVERSITY'],
};

function getCategory(division: DivisionKey): DrawCategory {
  return CATEGORY_DIVISIONS.MENS.includes(division) ? 'MENS' : 'WOMENS';
}

export function isMensTeam(team: Team): boolean {
  return getCategory(team.division) === 'MENS';
}

export type DrawTeam = Pick<Team, 'id' | 'teamName' | 'organizationName' | 'division'>;

export interface DrawMatchResult {
  id: string;
  /** Division of the selected team; the opponent can be from the other one. */
  division: DivisionKey;
  teamA: DrawTeam;
  teamB: DrawTeam;
  createdAt: Date;
}

export interface DrawState {
  /** Approved teams that have no opponent yet, each with the teams it can draw now. */
  undrawnTeams: (DrawTeam & { opponentIds: string[] })[];
  matches: DrawMatchResult[];
}

/** "OKLO (Pvt) Ltd" and "OKLO Private Limited" are the same company. */
function normalizeCompanyName(name: string): string {
  const words = name.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const legalWords = new Set(['pvt', 'private', 'ltd', 'limited', 'plc', 'inc', 'llc']);
  return words.filter((word) => !legalWords.has(word)).join(' ') || name.trim().toLowerCase();
}

/**
 * Groups teams that must not play each other: company teams with the same company name, plan or
 * captain account. University teams are not grouped. Teams that an admin added (and so approved)
 * under their own account can be from any company, so that account does not group them.
 */
export function groupByCompany(candidates: Team[]): Team[][] {
  let groups: { keys: Set<string>; members: Team[] }[] = [];
  for (const team of candidates) {
    const isCompany = team.division.endsWith('_INDUSTRY');
    const keys = isCompany
      ? [
          `name:${normalizeCompanyName(team.organizationName)}`,
          ...(team.captainUserId === team.reviewedBy ? [] : [`captain:${team.captainUserId}`]),
          ...(team.registrationGroupId ? [`plan:${team.registrationGroupId}`] : []),
        ]
      : [`team:${team.id}`];
    const merged = { keys: new Set(keys), members: [team] };
    groups = groups.filter((group) => {
      if (!keys.some((key) => group.keys.has(key))) return true;
      group.keys.forEach((key) => merged.keys.add(key));
      merged.members.unshift(...group.members);
      return false;
    });
    groups.push(merged);
  }
  return groups.map((group) => group.members);
}

/**
 * Teams the given team can draw: same gender, other company. Opponents that would leave only
 * same-company teams to pair at the end are skipped while there is another choice.
 */
export function getOpponents(team: Team, undrawn: Team[]): Team[] {
  const pool = undrawn.filter(
    (candidate) => getCategory(candidate.division) === getCategory(team.division),
  );
  const groups = groupByCompany(pool);
  const ownCompany = groups.find((group) => group.some((member) => member.id === team.id)) ?? [];
  const allowed = pool.filter((candidate) => !ownCompany.includes(candidate));

  // The rest can still all be paired if no company holds more than half of them.
  const restCount = pool.length - 2;
  const safe = allowed.filter((opponent) =>
    groups.every((group) => {
      const left = group.filter(
        (member) => member.id !== team.id && member.id !== opponent.id,
      ).length;
      return left <= Math.ceil(restCount / 2);
    }),
  );
  return safe.length > 0 ? safe : allowed;
}

export function toDrawTeam(team: Team): DrawTeam {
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
    undrawnTeams: undrawn.map((team) => ({
      ...toDrawTeam(team),
      opponentIds: getOpponents(team, undrawn).map((opponent) => opponent.id),
    })),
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
 * Draws a random opponent, company or university, for the selected team and saves the pair.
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
    if (isMensTeam(team)) {
      throw new ConflictError(
        "Men's teams are drawn into groups now. Refresh the page.",
        undefined,
        'MENS_USE_GROUP_DRAW',
      );
    }
    if (!undrawn.some((candidate) => candidate.id === teamId)) {
      throw new ConflictError('This team already has an opponent', undefined, 'TEAM_ALREADY_DRAWN');
    }

    const opponents = getOpponents(team, undrawn);
    const opponent = opponents.length > 0 ? opponents[randomInt(opponents.length)] : undefined;
    if (!opponent) {
      throw new ConflictError(
        'There are no teams left to draw',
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

/** Removes every drawn pair of the men's or women's draw, to start it again. */
export async function resetDraw(
  category: DrawCategory,
  actor: AdminActorContext,
): Promise<void> {
  await withTransaction(async (tx) => {
    const { editionYear } = await getActiveEventConfig(tx);
    const deleted = await tx
      .delete(drawMatches)
      .where(
        and(
          eq(drawMatches.editionYear, editionYear),
          inArray(drawMatches.division, CATEGORY_DIVISIONS[category]),
        ),
      )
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
