import { randomInt } from 'node:crypto';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import {
  db,
  withTransaction,
  type Database,
  type TransactionDatabase,
} from '../../db/index.js';
import { drawPlaces, teams, type DrawPlace, type Team } from '../../db/schema/index.js';
import { ConflictError, NotFoundError } from '../../lib/errors.js';
import { writeAuditLog } from '../../services/audit.service.js';
import { getActiveEventConfig } from '../teams/teams.service.js';
import { toAuditSnapshot, type AdminActorContext } from './admin.utils.js';
import { groupByCompany, isMensTeam, toDrawTeam, type DrawTeam } from './draw.service.js';

/**
 * The men's knockout draw: 4 groups of 8 places. In a group, place 1 plays 2, 3 plays 4, 5 plays 6
 * and 7 plays 8. A and B winners meet in one semi final, C and D winners in the other.
 * Larger groups come first in this order, so they are in opposite halves.
 */
const GROUPS = ['A', 'C', 'B', 'D'];
const GROUP_SIZE = 8;

const groupOf = (place: string): string => place.charAt(0);
const positionOf = (place: string): number => Number(place.charAt(1));
const opponentPlace = (place: string): string => {
  const position = positionOf(place);
  return `${groupOf(place)}${position % 2 === 0 ? position - 1 : position + 1}`;
};

export interface DrawnPlace {
  place: string;
  team: DrawTeam;
}

export interface GroupDrawState {
  /** Approved teams without a place, each with the places the wheel can give it now. */
  undrawnTeams: (DrawTeam & { places: string[] })[];
  drawn: DrawnPlace[];
  /** Places still waiting for a team. Any other empty place is a bye. */
  openPlaces: string[];
}

type TakenPlace = { place: string; team: Team };

/**
 * How many places each group (in GROUPS order) uses, so that the empty places are the last ones of
 * a group. Groups are as even as possible, but a group of 5 is avoided: its 5th team would reach
 * the group final without playing. `minSizes` keeps places that are already taken.
 */
function getGroupSizes(total: number, minSizes: number[]): number[] | undefined {
  let best: { sizes: number[]; score: number } | undefined;
  const visit = (sizes: number[], left: number): void => {
    const min = minSizes[sizes.length];
    if (min === undefined) {
      if (left !== 0) return;
      const score = sizes.reduce((sum, size) => sum + size * size + (size === 5 ? 1000 : 0), 0);
      if (!best || score < best.score) best = { sizes, score };
      return;
    }
    // Largest first, so the first of equally good splits gives the extra teams to the first groups.
    for (let size = Math.min(GROUP_SIZE, left); size >= min; size--) {
      visit([...sizes, size], left - size);
    }
  };
  visit([], total);
  return best?.sizes;
}

/** Open places, one for each team that still has to be drawn. */
export function getOpenPlaces(taken: TakenPlace[], undrawnCount: number): string[] {
  const takenPlaces = new Set(taken.map((entry) => entry.place));
  const minSizes = GROUPS.map((group) =>
    Math.max(0, ...[...takenPlaces].filter((place) => groupOf(place) === group).map(positionOf)),
  );
  const total = Math.min(taken.length + undrawnCount, GROUPS.length * GROUP_SIZE);
  // Teams that left after the draw can leave more gaps than there are teams: fill the first gaps.
  const sizes = getGroupSizes(total, minSizes) ?? minSizes;

  const open: string[] = [];
  for (let position = 1; position <= GROUP_SIZE; position++) {
    GROUPS.forEach((group, index) => {
      const place = `${group}${position}`;
      if (position <= (sizes[index] ?? 0) && !takenPlaces.has(place)) open.push(place);
    });
  }
  return open.slice(0, undrawnCount);
}

/** Whether every company's remaining teams can still go to groups without a colleague. */
function canSeparateCompanies(
  companies: { remaining: number; usedGroups: Set<string> }[],
  room: Map<string, number>,
): boolean {
  const groups = [...room.keys()];
  const failed = new Set<string>();

  const place = (index: number, groupIndex: number, left: number): boolean => {
    const company = companies[index];
    if (!company) return true;
    if (left === 0) return place(index + 1, 0, companies[index + 1]?.remaining ?? 0);
    const group = groups[groupIndex];
    if (group === undefined) return false;

    const key = [index, groupIndex, left, ...room.values()].join();
    if (failed.has(key)) return false;

    const free = room.get(group) ?? 0;
    if (free > 0 && !company.usedGroups.has(group)) {
      room.set(group, free - 1);
      const fits = place(index, groupIndex + 1, left - 1);
      room.set(group, free);
      if (fits) return true;
    }
    if (place(index, groupIndex + 1, left)) return true;
    failed.add(key);
    return false;
  };

  return place(0, 0, companies[0]?.remaining ?? 0);
}

/**
 * Places the wheel can give this team. Teams of one company go to different groups, and places that
 * would make this impossible for a later team are left out. If a company has more than 4 teams,
 * its teams are only kept from being first-round opponents while there is another place.
 */
export function getPlacesForTeam(team: Team, undrawn: Team[], taken: TakenPlace[]): string[] {
  const open = getOpenPlaces(taken, undrawn.length);
  const placeByTeam = new Map(taken.map((entry) => [entry.team.id, entry.place]));
  const companies = groupByCompany([...taken.map((entry) => entry.team), ...undrawn])
    .filter((members) => members.length > 1)
    .map((members) => {
      const places = members.flatMap((member) => placeByTeam.get(member.id) ?? []);
      return {
        isOwn: members.some((member) => member.id === team.id),
        remaining: members.length - places.length,
        places,
        usedGroups: new Set(places.map(groupOf)),
      };
    });
  const own = companies.find((company) => company.isOwn);

  const goodGroups = new Set(
    [...new Set(open.map(groupOf))].filter((group) => {
      if (own?.usedGroups.has(group)) return false;
      const room = new Map<string, number>();
      for (const place of open) room.set(groupOf(place), (room.get(groupOf(place)) ?? 0) + 1);
      room.set(group, (room.get(group) ?? 0) - 1);
      const after = companies.map((company) =>
        company.isOwn
          ? {
              remaining: company.remaining - 1,
              usedGroups: new Set([...company.usedGroups, group]),
            }
          : company,
      );
      return canSeparateCompanies(after, room);
    }),
  );

  const separated = open.filter((place) => goodGroups.has(groupOf(place)));
  if (separated.length > 0) return separated;
  const notOpponents = open.filter((place) => !own?.places.includes(opponentPlace(place)));
  return notOpponents.length > 0 ? notOpponents : open;
}

async function loadGroupDraw(client: Database | TransactionDatabase): Promise<{
  editionYear: number;
  allTeams: Team[];
  undrawn: Team[];
  taken: TakenPlace[];
  /** Places of teams that were withdrawn after the draw; they are free again. */
  stale: DrawPlace[];
}> {
  const { editionYear } = await getActiveEventConfig(client);
  const allTeams = await client
    .select()
    .from(teams)
    .where(eq(teams.editionYear, editionYear))
    .orderBy(asc(teams.teamName));
  const rows = await client
    .select()
    .from(drawPlaces)
    .where(eq(drawPlaces.editionYear, editionYear));

  const mensTeams = new Map(
    allTeams
      .filter((team) => team.status === 'APPROVED' && isMensTeam(team))
      .map((team) => [team.id, team]),
  );
  const taken: TakenPlace[] = [];
  const stale: DrawPlace[] = [];
  for (const row of rows) {
    const team = mensTeams.get(row.teamId);
    if (team) taken.push({ place: row.place, team });
    else stale.push(row);
  }
  const drawnIds = new Set(taken.map((entry) => entry.team.id));
  const undrawn = [...mensTeams.values()].filter((team) => !drawnIds.has(team.id));
  return { editionYear, allTeams, undrawn, taken, stale };
}

export async function getGroupDraw(): Promise<GroupDrawState> {
  const { undrawn, taken } = await loadGroupDraw(db);
  return {
    undrawnTeams: undrawn.map((team) => ({
      ...toDrawTeam(team),
      places: getPlacesForTeam(team, undrawn, taken),
    })),
    drawn: taken.map(({ place, team }) => ({ place, team: toDrawTeam(team) })),
    openPlaces: getOpenPlaces(taken, undrawn.length),
  };
}

/** Gives the selected team a random place. Picked here, so the wheel only shows a final result. */
export async function drawPlaceForTeam(
  teamId: string,
  actor: AdminActorContext,
): Promise<DrawnPlace> {
  return withTransaction(async (tx) => {
    // One draw at a time, so two teams can never get the same place.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('team-draw'))`);
    const { editionYear, allTeams, undrawn, taken, stale } = await loadGroupDraw(tx);

    const team = allTeams.find((candidate) => candidate.id === teamId);
    if (!team) {
      throw new NotFoundError('Team not found', 'TEAM_NOT_FOUND');
    }
    if (team.status !== 'APPROVED' || !isMensTeam(team)) {
      throw new ConflictError(
        "Only approved men's teams can be drawn into the groups",
        undefined,
        'TEAM_NOT_APPROVED',
      );
    }
    if (!undrawn.some((candidate) => candidate.id === teamId)) {
      throw new ConflictError('This team already has a place', undefined, 'TEAM_ALREADY_DRAWN');
    }

    const places = getPlacesForTeam(team, undrawn, taken);
    const place = places.length > 0 ? places[randomInt(places.length)] : undefined;
    if (!place) {
      throw new ConflictError('All 32 places are taken', undefined, 'NO_PLACES_LEFT');
    }

    if (stale.length > 0) {
      await tx.delete(drawPlaces).where(
        inArray(
          drawPlaces.id,
          stale.map((row) => row.id),
        ),
      );
      await writeDeletedAudit(stale, actor, tx);
    }

    const [created] = await tx
      .insert(drawPlaces)
      .values({ editionYear, place, teamId, drawnBy: actor.actorUserId })
      .returning();
    if (!created) {
      throw new Error('Failed to save the draw');
    }
    await writeAuditLog(
      {
        actorUserId: actor.actorUserId,
        action: 'DRAW_PLACE_CREATED',
        entityType: 'draw_place',
        entityId: created.id,
        afterState: { ...toAuditSnapshot(created), teamName: team.teamName },
        ipAddress: actor.ipAddress,
      },
      tx,
    );
    return { place, team: toDrawTeam(team) };
  });
}

/** Takes one team's place back, so the team can be drawn again. */
export async function undoDrawPlace(teamId: string, actor: AdminActorContext): Promise<void> {
  await withTransaction(async (tx) => {
    const deleted = await tx.delete(drawPlaces).where(eq(drawPlaces.teamId, teamId)).returning();
    if (deleted.length === 0) {
      throw new NotFoundError('This team has no place', 'DRAW_PLACE_NOT_FOUND');
    }
    await writeDeletedAudit(deleted, actor, tx);
  });
}

/** Empties all groups, to start the men's draw again. */
export async function resetGroupDraw(actor: AdminActorContext): Promise<void> {
  await withTransaction(async (tx) => {
    const { editionYear } = await getActiveEventConfig(tx);
    const deleted = await tx
      .delete(drawPlaces)
      .where(eq(drawPlaces.editionYear, editionYear))
      .returning();
    await writeDeletedAudit(deleted, actor, tx);
  });
}

async function writeDeletedAudit(
  deleted: DrawPlace[],
  actor: AdminActorContext,
  tx: TransactionDatabase,
): Promise<void> {
  for (const row of deleted) {
    await writeAuditLog(
      {
        actorUserId: actor.actorUserId,
        action: 'DRAW_PLACE_DELETED',
        entityType: 'draw_place',
        entityId: row.id,
        beforeState: toAuditSnapshot(row),
        ipAddress: actor.ipAddress,
      },
      tx,
    );
  }
}
