import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  attachSlipSchema,
  createTeamSchema,
  presignSlipSchema,
  putPlayersSchema,
  slipIdParamsSchema,
  teamIdParamsSchema,
  updateTeamSchema,
} from '../../src/modules/teams/teams.schemas.js';

function makePlayer(index: number, overrides: Record<string, unknown> = {}) {
  return {
    fullName: `Player ${index}`,
    role: 'BATTER',
    isCaptain: index === 1,
    isSubstitute: index > 6,
    identifierType: 'NIC',
    identifierNumber: `19980000000${index}`,
    jerseyNumber: index,
    tshirtSize: 'M',
    ...overrides,
  };
}

describe('teams.schemas', () => {
  it('validates and normalizes createTeamSchema and updateTeamSchema payloads', () => {
    const parsedCreate = createTeamSchema.parse({
      division: 'MENS_INDUSTRY',
      teamName: '  Acme Strikers  ',
      organizationName: '  Acme Tech Lanka ',
      captainName: ' Kamal Perera ',
      captainEmail: '  Kamal.Perera@Acme.LK ',
      captainPhone: '+94 77 123 4567',
      viceCaptainPhone: '',
    });

    expect(parsedCreate).toEqual({
      division: 'MENS_INDUSTRY',
      teamName: 'Acme Strikers',
      organizationName: 'Acme Tech Lanka',
      captainName: 'Kamal Perera',
      captainEmail: 'kamal.perera@acme.lk',
      captainPhone: '+94 77 123 4567',
      viceCaptainPhone: null,
    });

    const parsedUpdate = updateTeamSchema.parse({
      teamName: '  Acme Titans  ',
      captainEmail: ' CAPTAIN@ACME.LK ',
    });
    expect(parsedUpdate).toEqual({
      teamName: 'Acme Titans',
      captainEmail: 'captain@acme.lk',
    });

    expect(
      createTeamSchema.safeParse({
        division: 'UNKNOWN_DIV',
        teamName: 'Test',
        organizationName: 'Org',
        captainName: 'Cap',
        captainEmail: 'bad-email',
        captainPhone: 'invalid',
      }).success,
    ).toBe(false);
  });

  it('validates UUID route params', () => {
    const id = randomUUID();
    expect(teamIdParamsSchema.parse({ teamId: id })).toEqual({ teamId: id });
    expect(slipIdParamsSchema.parse({ slipId: id })).toEqual({ slipId: id });
    expect(teamIdParamsSchema.safeParse({ teamId: 'not-a-uuid' }).success).toBe(false);
    expect(slipIdParamsSchema.safeParse({ slipId: '123' }).success).toBe(false);
  });

  it('allows incomplete squads up to 6 playing + 2 subs and 1 captain, and normalizes IDs', () => {
    const sixPlayers = Array.from({ length: 6 }, (_, i) =>
      makePlayer(i + 1, {
        isSubstitute: false,
        identifierNumber: `  nic-2000-${i + 1}abc  `,
      }),
    );

    const parsedSix = putPlayersSchema.parse({ players: sixPlayers });
    expect(parsedSix.players).toHaveLength(6);
    expect(parsedSix.players[0]?.identifierNumber).toBe('NIC-2000-1ABC');

    const eightPlayers = Array.from({ length: 8 }, (_, i) => makePlayer(i + 1));
    expect(putPlayersSchema.safeParse({ players: eightPlayers }).success).toBe(true);

    // Fewer than 6 is allowed, but not an empty squad
    expect(putPlayersSchema.safeParse({ players: sixPlayers.slice(0, 2) }).success).toBe(true);
    expect(putPlayersSchema.safeParse({ players: [] }).success).toBe(false);

    // IDs may be missing, and missing IDs are not duplicates; a short ID is still a typo
    const noIds = sixPlayers.map(({ identifierNumber: _id, ...p }) => p);
    expect(putPlayersSchema.parse({ players: noIds }).players[0]?.identifierNumber).toBe('');
    const shortId = [{ ...sixPlayers[0], identifierNumber: '12' }];
    expect(putPlayersSchema.safeParse({ players: shortId }).success).toBe(false);

    // Too many (> 8)
    const ninePlayers = Array.from({ length: 9 }, (_, i) => makePlayer(i + 1));
    expect(putPlayersSchema.safeParse({ players: ninePlayers }).success).toBe(false);

    // 0 captains is allowed
    const noCaptain = sixPlayers.map((p) => ({ ...p, isCaptain: false }));
    expect(putPlayersSchema.safeParse({ players: noCaptain }).success).toBe(true);

    // 2 captains
    const twoCaptains = sixPlayers.map((p, i) => ({ ...p, isCaptain: i < 2 }));
    expect(putPlayersSchema.safeParse({ players: twoCaptains }).success).toBe(false);

    // > 2 substitutes (e.g. 7 players with 3 subs -> only 4 playing)
    const tooManySubs = Array.from({ length: 7 }, (_, i) =>
      makePlayer(i + 1, { isSubstitute: i >= 4 }),
    );
    expect(putPlayersSchema.safeParse({ players: tooManySubs }).success).toBe(false);

    // 7 players with 0 substitutes (7 playing members exceeds 6)
    const sevenPlaying = Array.from({ length: 7 }, (_, i) =>
      makePlayer(i + 1, { isSubstitute: false }),
    );
    expect(putPlayersSchema.safeParse({ players: sevenPlaying }).success).toBe(false);

    // Intra-squad duplicate identifierNumber (case-insensitive)
    const dupIds = sixPlayers.map((p, i) =>
      i === 5 ? { ...p, identifierNumber: 'nic-2000-1abc' } : p,
    );
    const dupResult = putPlayersSchema.safeParse({ players: dupIds });
    expect(dupResult.success).toBe(false);

    // Invalid t-shirt size
    const badSize = sixPlayers.map((p, i) => (i === 0 ? { ...p, tshirtSize: 'XXXL' } : p));
    expect(putPlayersSchema.safeParse({ players: badSize }).success).toBe(false);
  });

  it('validates presignSlipSchema and attachSlipSchema', () => {
    expect(
      presignSlipSchema.parse({
        contentType: 'application/pdf',
        contentLength: 102400,
      }),
    ).toEqual({
      contentType: 'application/pdf',
      contentLength: 102400,
    });

    expect(
      presignSlipSchema.safeParse({
        contentType: 'image/svg+xml',
        contentLength: 1024,
      }).success,
    ).toBe(false);

    expect(
      presignSlipSchema.safeParse({
        contentType: 'image/jpeg',
        contentLength: 0,
      }).success,
    ).toBe(false);

    const parsedAttach = attachSlipSchema.parse({
      stagingKey: '  staging/slips/abc123.jpg  ',
      bankName: ' Commercial Bank ',
      paymentMethod: 'BANK_TRANSFER',
      referenceNumber: ' COMB-2026-9988 ',
      paidAmountLkr: '25000',
      paidAt: '2026-05-10T10:30:00+05:30',
    });

    expect(parsedAttach).toEqual({
      stagingKey: 'staging/slips/abc123.jpg',
      bankName: 'Commercial Bank',
      paymentMethod: 'BANK_TRANSFER',
      referenceNumber: 'COMB-2026-9988',
      paidAmountLkr: 25000,
      paidAt: '2026-05-10T10:30:00+05:30',
    });

    expect(
      attachSlipSchema.safeParse({
        stagingKey: 'staging/slips/abc123.jpg',
        bankName: 'Commercial Bank',
        paymentMethod: 'BANK_TRANSFER',
        referenceNumber: 'COMB-2026-9988',
        paidAmountLkr: 0,
        paidAt: '2026-05-10T10:30:00+05:30',
      }).success,
    ).toBe(false);
  });
});
