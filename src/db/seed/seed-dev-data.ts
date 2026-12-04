import argon2 from 'argon2';
import { eq, sql } from 'drizzle-orm';
import { ARGON2_OPTIONS } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { db } from '../index.js';
import {
  announcements,
  mediaAssets,
  partners,
  paymentSlips,
  players,
  siteStats,
  teams,
  users,
  winners,
} from '../schema/index.js';

const DEV_REVIEWER_EMAIL = 'reviewer@fitsixes.lk';
const DEV_CAPTAIN_EMAIL = 'captain@fitsixes.lk';
const DEV_APPROVED_TEAM_ID = '11111111-1111-4111-8111-111111111001';
const DEV_DRAFT_TEAM_ID = '11111111-1111-4111-8111-111111111002';
const DEV_PAYMENT_SLIP_ID = '33333333-3333-4333-8333-333333333001';
const DEV_PLAYER_IDS = [
  '22222222-2222-4222-8222-222222222001',
  '22222222-2222-4222-8222-222222222002',
  '22222222-2222-4222-8222-222222222003',
  '22222222-2222-4222-8222-222222222004',
  '22222222-2222-4222-8222-222222222005',
  '22222222-2222-4222-8222-222222222006',
] as const;

export async function seedDevData(adminUserId: string): Promise<void> {
  const [winnerCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(winners);

  if ((winnerCount?.count ?? 0) === 0) {
    await db.insert(winners).values([
      {
        editionYear: 2024,
        division: 'MENS',
        title: "2024 men's champions",
        teamName: 'Revocare Solutions',
        imageUrl: '/images/2024-men-s-champions.webp',
        sortOrder: 1,
        isPublished: true,
      },
      {
        editionYear: 2024,
        division: 'WOMENS',
        title: "2024 women's champions",
        teamName: 'Vitalhub',
        imageUrl: '/images/2024-women-s-champions.webp',
        sortOrder: 2,
        isPublished: true,
      },
      {
        editionYear: 2023,
        division: 'WOMENS',
        title: "2023 women's champions",
        teamName: 'Creative Software',
        imageUrl: '/images/2023-women-s-champions.webp',
        sortOrder: 3,
        isPublished: true,
      },
      {
        editionYear: 2022,
        division: 'WOMENS',
        title: "2022 women's champions",
        teamName: 'Faculty of Information Technology',
        imageUrl: '/images/2022-women-s-champions.webp',
        sortOrder: 4,
        isPublished: true,
      },
      {
        editionYear: 2023,
        division: 'MENS',
        title: "2023 men's champions",
        teamName: 'DirectFN',
        imageUrl: '/images/2023-men-s-champions.webp',
        sortOrder: 5,
        isPublished: true,
      },
    ]);
    console.log('[seed:dev] Seeded 5 winners');
  }

  const [partnerCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(partners);

  if ((partnerCount?.count ?? 0) === 0) {
    await db.insert(partners).values([
      {
        editionYear: 2025,
        name: 'Cloud Solutions International',
        tier: 'PLATINUM',
        logoUrl: '/images/cloud-solutions-international.webp',
        websiteUrl: null,
        darkBackground: false,
        sortOrder: 1,
        isPublished: true,
      },
      {
        editionYear: 2025,
        name: 'Creative Software',
        tier: 'GOLD',
        logoUrl: '/images/creative-software.webp',
        websiteUrl: null,
        darkBackground: false,
        sortOrder: 2,
        isPublished: true,
      },
      {
        editionYear: 2025,
        name: 'Intervest Software Technologies',
        tier: 'SILVER',
        logoUrl: '/images/intervest-software-technologies.webp',
        websiteUrl: null,
        darkBackground: false,
        sortOrder: 3,
        isPublished: true,
      },
      {
        editionYear: 2025,
        name: 'Evonsys',
        tier: 'SILVER',
        logoUrl: '/images/evonsys.webp',
        websiteUrl: null,
        darkBackground: true,
        sortOrder: 4,
        isPublished: true,
      },
      {
        editionYear: 2025,
        name: 'Azbow',
        tier: 'SILVER',
        logoUrl: '/images/azbow.webp',
        websiteUrl: null,
        darkBackground: false,
        sortOrder: 5,
        isPublished: true,
      },
      {
        editionYear: 2025,
        name: 'XigeniX',
        tier: 'BRONZE',
        logoUrl: '/images/xigenix.webp',
        websiteUrl: null,
        darkBackground: false,
        sortOrder: 6,
        isPublished: true,
      },
      {
        editionYear: 2025,
        name: 'Thomson Reuters',
        tier: 'BRONZE',
        logoUrl: '/images/thomson-reuters.webp',
        websiteUrl: null,
        darkBackground: false,
        sortOrder: 7,
        isPublished: true,
      },
      {
        editionYear: 2025,
        name: 'Data Capture Experts',
        tier: 'BRONZE',
        logoUrl: '/images/data-capture-experts.webp',
        websiteUrl: null,
        darkBackground: false,
        sortOrder: 8,
        isPublished: true,
      },
    ]);
    console.log('[seed:dev] Seeded 8 partners');
  }

  const [mediaCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(mediaAssets);

  if ((mediaCount?.count ?? 0) === 0) {
    const gallerySeed: Array<{
      imageUrl: string;
      altText: string;
      galleryColumn: 1 | 2 | 3;
      galleryOrder: number;
    }> = [
      // Column 1 (4 items, flat indices 0..3)
      {
        imageUrl: '/images/players-high-fiving.webp',
        altText: 'Players high-fiving',
        galleryColumn: 1,
        galleryOrder: 1,
      },
      {
        imageUrl: '/images/batters-running-between-wickets.webp',
        altText: 'Batters running between wickets',
        galleryColumn: 1,
        galleryOrder: 2,
      },
      {
        imageUrl: '/images/fireworks-at-night.webp',
        altText: 'Fireworks at night',
        galleryColumn: 1,
        galleryOrder: 3,
      },
      {
        imageUrl: '/images/a-guest-with-two-costumed-mascots.webp',
        altText: 'A guest with two costumed mascots',
        galleryColumn: 1,
        galleryOrder: 4,
      },
      // Column 2 (5 items, flat indices 4..8)
      {
        imageUrl: '/images/players-setting-the-field.webp',
        altText: 'Players setting the field',
        galleryColumn: 2,
        galleryOrder: 1,
      },
      {
        imageUrl: '/images/tournament-trophies.webp',
        altText: 'Tournament trophies',
        galleryColumn: 2,
        galleryOrder: 2,
      },
      {
        imageUrl: '/images/teammates-celebrating.webp',
        altText: 'Teammates celebrating',
        galleryColumn: 2,
        galleryOrder: 3,
      },
      {
        imageUrl: '/images/commentators-at-the-stand.webp',
        altText: 'Commentators at the stand',
        galleryColumn: 2,
        galleryOrder: 4,
      },
      {
        imageUrl: '/images/stumps-on-the-pitch.webp',
        altText: 'Stumps on the pitch',
        galleryColumn: 2,
        galleryOrder: 5,
      },
      // Column 3 (4 items, flat indices 9..12)
      {
        imageUrl: '/images/a-team-walking-onto-the-ground.webp',
        altText: 'A team walking onto the ground',
        galleryColumn: 3,
        galleryOrder: 1,
      },
      {
        imageUrl: '/images/a-giant-fit-sixes-bat-at-the-venue.webp',
        altText: 'A giant FIT Sixes bat at the venue',
        galleryColumn: 3,
        galleryOrder: 2,
      },
      {
        imageUrl: '/images/players-shaking-hands.webp',
        altText: 'Players shaking hands',
        galleryColumn: 3,
        galleryOrder: 3,
      },
      {
        imageUrl: '/images/a-speaker-at-the-ceremony.webp',
        altText: 'A speaker at the ceremony',
        galleryColumn: 3,
        galleryOrder: 4,
      },
    ];

    const ringIndexOrder = new Map<number, number>(
      [0, 4, 8, 1, 9, 5, 2].map((flatIdx, ringPos) => [flatIdx, ringPos + 1]),
    );

    const sampleMedia = gallerySeed.map((item, idx) => {
      const ringOrder = ringIndexOrder.get(idx) ?? null;
      return {
        editionYear: 2025,
        imageUrl: item.imageUrl,
        altText: item.altText,
        galleryColumn: item.galleryColumn,
        galleryOrder: item.galleryOrder,
        showInRing: ringOrder !== null,
        ringOrder,
        width: 900,
        height: 1200,
        isPublished: true,
      };
    });
    await db.insert(mediaAssets).values(sampleMedia);
    console.log('[seed:dev] Seeded 13 media_assets (7 in PhotoRing)');
  }

  const [statCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(siteStats);

  if ((statCount?.count ?? 0) === 0) {
    await db.insert(siteStats).values([
      {
        key: 'undergraduates',
        label: 'Undergraduates',
        manualValue: 1000,
        suffix: '+',
        backgroundImageUrl: '/images/a-team-walking-onto-the-ground.webp',
        mode: 'MANUAL',
        computedSource: 'PARTICIPANTS',
        sortOrder: 1,
        isPublished: true,
      },
      {
        key: 'matches',
        label: 'Matches',
        manualValue: 50,
        suffix: '+',
        backgroundImageUrl: '/images/batters-running-between-wickets.webp',
        mode: 'MANUAL',
        computedSource: 'MATCHES',
        sortOrder: 2,
        isPublished: true,
      },
      {
        key: 'companies',
        label: 'Companies',
        manualValue: 30,
        suffix: '+',
        backgroundImageUrl: '/images/players-shaking-hands.webp',
        mode: 'MANUAL',
        computedSource: 'ORGANIZATIONS',
        sortOrder: 3,
        isPublished: true,
      },
    ]);
    console.log('[seed:dev] Seeded 3 site_stats');
  }

  const [annCount] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(announcements);

  if ((annCount?.count ?? 0) === 0) {
    await db.insert(announcements).values([
      {
        title: 'FIT Sixes 2K26 Preparations Underway',
        body: 'Tournament dates and registration window details will be announced soon. Stay tuned!',
        severity: 'INFO',
        targetAudience: 'PUBLIC',
        isPinned: true,
        publishedAt: new Date(),
        createdBy: adminUserId,
      },
    ]);
    console.log('[seed:dev] Seeded sample announcement');
  }

  const devPassword = env.ADMIN_SEED_PASSWORD ?? 'ChangeMe123!@#';
  const passwordHash = await argon2.hash(devPassword, {
    type: argon2.argon2id,
    ...ARGON2_OPTIONS,
  });
  const now = new Date();

  await db
    .insert(users)
    .values([
      {
        email: DEV_REVIEWER_EMAIL,
        passwordHash,
        fullName: 'FIT Sixes Reviewer',
        phone: '+94770000001',
        organizationType: 'INTERNAL',
        organizationName: "IT Faculty Students' Union, University of Moratuwa",
        role: 'REVIEWER',
        emailVerifiedAt: now,
        isActive: true,
      },
      {
        email: DEV_CAPTAIN_EMAIL,
        passwordHash,
        fullName: 'Kamal Perera',
        phone: '+94771234567',
        organizationType: 'INDUSTRY',
        organizationName: 'Acme Tech Lanka',
        role: 'CAPTAIN',
        emailVerifiedAt: now,
        isActive: true,
      },
    ])
    .onConflictDoNothing();

  const [reviewer] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(sql`lower(${users.email})`, DEV_REVIEWER_EMAIL))
    .limit(1);

  const [captain] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(sql`lower(${users.email})`, DEV_CAPTAIN_EMAIL))
    .limit(1);

  if (!reviewer || !captain) {
    throw new Error('[seed:dev] Failed to resolve seeded reviewer or captain user');
  }

  await db
    .insert(teams)
    .values([
      {
        id: DEV_APPROVED_TEAM_ID,
        editionYear: 2026,
        registrationCode: 'FS26-MI-001',
        captainUserId: captain.id,
        division: 'MENS_INDUSTRY',
        teamName: 'Acme Strikers',
        organizationName: 'Acme Tech Lanka',
        captainName: 'Kamal Perera',
        captainEmail: DEV_CAPTAIN_EMAIL,
        captainPhone: '+94771234567',
        viceCaptainPhone: '+94777654321',
        status: 'APPROVED',
        feeAmountLkr: 30000,
        reviewNotes: 'Payment slip verified by committee.',
        reviewedBy: reviewer.id,
        reviewedAt: now,
        submittedAt: now,
      },
      {
        id: DEV_DRAFT_TEAM_ID,
        editionYear: 2026,
        registrationCode: null,
        captainUserId: captain.id,
        division: 'MENS_UNIVERSITY',
        teamName: 'UoM IT Mavericks',
        organizationName: 'University of Moratuwa',
        captainName: 'Kamal Perera',
        captainEmail: DEV_CAPTAIN_EMAIL,
        captainPhone: '+94771234567',
        viceCaptainPhone: null,
        status: 'DRAFT',
        feeAmountLkr: 10000,
      },
    ])
    .onConflictDoNothing();

  const [approvedTeam] = await db
    .select({ id: teams.id })
    .from(teams)
    .where(eq(teams.id, DEV_APPROVED_TEAM_ID))
    .limit(1);

  if (approvedTeam) {
    await db
      .insert(players)
      .values([
        {
          id: DEV_PLAYER_IDS[0],
          teamId: approvedTeam.id,
          fullName: 'Kamal Perera',
          role: 'ALL_ROUNDER',
          isCaptain: true,
          isSubstitute: false,
          identifierType: 'NIC',
          identifierNumber: '199812345678',
          jerseyNumber: 7,
          tshirtSize: 'L',
        },
        {
          id: DEV_PLAYER_IDS[1],
          teamId: approvedTeam.id,
          fullName: 'Nimal Silva',
          role: 'BATTER',
          isCaptain: false,
          isSubstitute: false,
          identifierType: 'NIC',
          identifierNumber: '199923456789',
          jerseyNumber: 10,
          tshirtSize: 'M',
        },
        {
          id: DEV_PLAYER_IDS[2],
          teamId: approvedTeam.id,
          fullName: 'Kasun Fernando',
          role: 'BOWLER',
          isCaptain: false,
          isSubstitute: false,
          identifierType: 'NIC',
          identifierNumber: '199734567890',
          jerseyNumber: 18,
          tshirtSize: 'L',
        },
        {
          id: DEV_PLAYER_IDS[3],
          teamId: approvedTeam.id,
          fullName: 'Ruwan Jayawardena',
          role: 'WICKET_KEEPER',
          isCaptain: false,
          isSubstitute: false,
          identifierType: 'NIC',
          identifierNumber: '200045678901',
          jerseyNumber: 1,
          tshirtSize: 'M',
        },
        {
          id: DEV_PLAYER_IDS[4],
          teamId: approvedTeam.id,
          fullName: 'Dilshan Bandara',
          role: 'BATTER',
          isCaptain: false,
          isSubstitute: false,
          identifierType: 'COMPANY_ID',
          identifierNumber: 'ACME-EMP-105',
          jerseyNumber: 23,
          tshirtSize: 'XL',
        },
        {
          id: DEV_PLAYER_IDS[5],
          teamId: approvedTeam.id,
          fullName: 'Tharindu Mendis',
          role: 'BOWLER',
          isCaptain: false,
          isSubstitute: false,
          identifierType: 'COMPANY_ID',
          identifierNumber: 'ACME-EMP-106',
          jerseyNumber: 99,
          tshirtSize: 'S',
        },
      ])
      .onConflictDoNothing();

    await db
      .insert(paymentSlips)
      .values([
        {
          id: DEV_PAYMENT_SLIP_ID,
          teamId: approvedTeam.id,
          uploadedBy: captain.id,
          fileKey: `slips/2026/${approvedTeam.id}/${DEV_PAYMENT_SLIP_ID}.jpg`,
          fileMimeType: 'image/jpeg',
          fileSizeBytes: 245760,
          bankName: 'Commercial Bank',
          paymentMethod: 'BANK_TRANSFER',
          referenceNumber: 'COMB-2026-0001',
          paidAmountLkr: 30000,
          paidAt: now,
          status: 'VERIFIED',
          reviewerNotes: 'Verified against bank statement.',
          reviewedBy: reviewer.id,
          reviewedAt: now,
        },
      ])
      .onConflictDoNothing();
  }

  console.log('[seed:dev] Ensured sample reviewer, captain, teams, players, and payment slip');
}
