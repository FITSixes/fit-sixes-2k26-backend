import { describe, expect, it, vi } from 'vitest';
import type { Team } from '../../src/db/schema/index.js';

vi.mock('../../src/db/index.js', () => ({ db: {}, withTransaction: vi.fn() }));
const { getOpenPlaces, getPlacesForTeam } = await import(
  '../../src/modules/admin/group-draw.service.js'
);

const makeTeams = (companies: string[]): Team[] =>
  companies.map(
    (organizationName, i) =>
      ({
        id: `t${i}`,
        organizationName,
        captainUserId: `c${i}`,
        registrationGroupId: null,
        division: 'MENS_INDUSTRY',
      }) as Team,
  );

const pick = <T>(items: T[]): T => items[Math.floor(Math.random() * items.length)]!;

/** Draws all teams in a random order, the way an admin might choose them. */
function runDraw(allTeams: Team[]): Map<string, Team> {
  const taken: { place: string; team: Team }[] = [];
  let undrawn = [...allTeams];
  while (undrawn.length > 0) {
    const team = pick(undrawn);
    const places = getPlacesForTeam(team, undrawn, taken);
    expect(places.length).toBeGreaterThan(0);
    taken.push({ place: pick(places), team });
    undrawn = undrawn.filter((candidate) => candidate !== team);
  }
  return new Map(taken.map((entry) => [entry.place, entry.team]));
}

const singles = (count: number) => Array.from({ length: count }, (_, i) => `Company ${i}`);

describe("men's group draw", () => {
  const groupSizes = (places: string[]) =>
    ['A', 'B', 'C', 'D'].map((group) => {
      const positions = places.filter((place) => place.startsWith(group)).map((place) => +place[1]!);
      // The empty places are always the last ones of the group.
      expect(positions.sort()).toEqual(positions.map((_, i) => i + 1));
      return positions.length;
    });

  it('leaves the last places of each group empty, and no team reaches a group final unplayed', () => {
    for (let count = 16; count <= 32; count++) {
      const sizes = groupSizes([...runDraw(makeTeams(singles(count))).keys()]);
      expect(sizes.reduce((sum, size) => sum + size)).toBe(count);
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(3);
      expect(sizes).not.toContain(5);
    }
    expect(groupSizes(getOpenPlaces([], 22))).toEqual([6, 6, 6, 4]);
    expect(groupSizes(getOpenPlaces([], 24))).toEqual([6, 6, 6, 6]);
    expect(groupSizes(getOpenPlaces([], 32))).toEqual([8, 8, 8, 8]);
  });

  it('opens places for teams approved during or after the draw', () => {
    const teams = makeTeams(singles(24));
    const taken = [...runDraw(teams.slice(0, 22))].map(([place, team]) => ({ place, team }));
    expect(getOpenPlaces(taken, 2)).toEqual(['D5', 'D6']);
  });

  it('keeps places that are already taken, and fills gaps of teams that left', () => {
    const [a, b, c] = makeTeams(singles(3));
    const taken = [
      { place: 'A8', team: a! },
      { place: 'B8', team: b! },
      { place: 'C8', team: c! },
    ];
    expect(getOpenPlaces(taken, 2)).toEqual(['A1', 'C1']);
    expect(groupSizes([...getOpenPlaces(taken, 29), 'A8', 'B8', 'C8'])).toEqual([8, 8, 8, 8]);
    expect(getOpenPlaces(taken, 40)).toHaveLength(29);
  });

  it('does not treat teams that an admin added under their own account as one company', () => {
    const added = makeTeams(singles(22)).map(
      (team, i) => (i < 8 ? { ...team, captainUserId: 'admin', reviewedBy: 'admin' } : team),
    );
    expect(getPlacesForTeam(added[0]!, added.slice(1), [{ place: 'A1', team: added[1]! }]))
      .toContain('A2');
  });

  it('always puts teams of one company in different groups', () => {
    const doubles = ['OKLO', 'SC', 'GTN', 'X', 'Y', 'Z'].flatMap((name) => [name, `${name} (Pvt) Ltd`]);
    const lineUps = [
      [...doubles.slice(0, 6), ...singles(16)], // like the real 22 teams
      [...doubles, 'Big', 'Big', 'Big', 'Big', 'Trio', 'Trio', 'Trio', ...singles(13)], // full
    ];
    for (const lineUp of lineUps) {
      for (let round = 0; round < 150; round++) {
        const seen = new Set<string>();
        for (const [place, team] of runDraw(makeTeams(lineUp))) {
          const key = `${place.charAt(0)} ${team.organizationName.replace(' (Pvt) Ltd', '')}`;
          expect(seen.has(key)).toBe(false);
          seen.add(key);
        }
      }
    }
  });

  it('still gives every team a place when a company has more teams than groups', () => {
    const bracket = runDraw(makeTeams([...Array<string>(6).fill('Huge'), ...singles(26)]));
    expect(bracket.size).toBe(32);
  });
});
