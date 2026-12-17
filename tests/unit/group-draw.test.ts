import { describe, expect, it, vi } from 'vitest';
import type { Team } from '../../src/db/schema/index.js';

vi.mock('../../src/db/index.js', () => ({ db: {}, withTransaction: vi.fn() }));
const { PLACE_ORDER, getPlacesForTeam } = await import(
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
  it('has 32 different places', () => {
    expect(new Set(PLACE_ORDER).size).toBe(32);
  });

  it('spreads any number of teams evenly, with a team in every first-round match', () => {
    for (let count = 16; count <= 32; count++) {
      const bracket = runDraw(makeTeams(singles(count)));
      expect(bracket.size).toBe(count);
      const sizes = ['A', 'B', 'C', 'D'].map(
        (group) => [...bracket.keys()].filter((place) => place.startsWith(group)).length,
      );
      expect(Math.max(...sizes) - Math.min(...sizes)).toBeLessThanOrEqual(1);
      for (const group of ['A', 'B', 'C', 'D']) {
        for (const position of [1, 2, 3, 4]) {
          expect(
            bracket.has(`${group}${position}`) || bracket.has(`${group}${9 - position}`),
          ).toBe(true);
        }
      }
    }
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
