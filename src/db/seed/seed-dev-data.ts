import { sql } from 'drizzle-orm';
import { db } from '../index.js';
import {
  announcements,
  mediaAssets,
  partners,
  siteStats,
  winners,
} from '../schema/index.js';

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
        imageUrl: '/images/winner-2024-men.webp',
        sortOrder: 1,
        isPublished: true,
      },
      {
        editionYear: 2024,
        division: 'WOMENS',
        title: "2024 women's champions",
        teamName: 'UoM IT Batch 21',
        imageUrl: '/images/winner-2024-women.webp',
        sortOrder: 2,
        isPublished: true,
      },
      {
        editionYear: 2023,
        division: 'MENS',
        title: "2023 men's champions",
        teamName: 'WSO2 Strikers',
        imageUrl: '/images/winner-2023-men.webp',
        sortOrder: 3,
        isPublished: true,
      },
      {
        editionYear: 2023,
        division: 'WOMENS',
        title: "2023 women's champions",
        teamName: 'Sysco LABS Warriors',
        imageUrl: '/images/winner-2023-women.webp',
        sortOrder: 4,
        isPublished: true,
      },
      {
        editionYear: 2022,
        division: 'WOMENS',
        title: "2022 women's champions",
        teamName: 'UoM IT Strikers',
        imageUrl: '/images/winner-2022-women.webp',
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
        logoUrl: '/images/partner-1.webp',
        websiteUrl: 'https://example.com/csi',
        darkBackground: false,
        sortOrder: 1,
        isPublished: true,
      },
      {
        editionYear: 2025,
        name: 'WSO2',
        tier: 'GOLD',
        logoUrl: '/images/partner-2.webp',
        websiteUrl: 'https://wso2.com',
        darkBackground: false,
        sortOrder: 2,
        isPublished: true,
      },
      {
        editionYear: 2025,
        name: 'Sysco LABS',
        tier: 'GOLD',
        logoUrl: '/images/partner-3.webp',
        websiteUrl: 'https://syscolabs.lk',
        darkBackground: true,
        sortOrder: 3,
        isPublished: true,
      },
      {
        editionYear: 2025,
        name: 'IFS',
        tier: 'SILVER',
        logoUrl: '/images/partner-4.webp',
        websiteUrl: 'https://ifs.com',
        darkBackground: false,
        sortOrder: 4,
        isPublished: true,
      },
      {
        editionYear: 2025,
        name: 'LSEG Technology',
        tier: 'SILVER',
        logoUrl: '/images/partner-5.webp',
        websiteUrl: 'https://lseg.com',
        darkBackground: true,
        sortOrder: 5,
        isPublished: true,
      },
      {
        editionYear: 2025,
        name: 'Virtusa',
        tier: 'BRONZE',
        logoUrl: '/images/partner-6.webp',
        websiteUrl: 'https://virtusa.com',
        darkBackground: false,
        sortOrder: 6,
        isPublished: true,
      },
      {
        editionYear: 2025,
        name: '99x',
        tier: 'BRONZE',
        logoUrl: '/images/partner-7.webp',
        websiteUrl: 'https://99x.io',
        darkBackground: false,
        sortOrder: 7,
        isPublished: true,
      },
      {
        editionYear: 2025,
        name: 'PickMe',
        tier: 'MEDIA',
        logoUrl: '/images/partner-8.webp',
        websiteUrl: 'https://pickme.lk',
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
    const sampleMedia = Array.from({ length: 13 }, (_, idx) => {
      const n = idx + 1;
      const galleryColumn = ((idx % 3) + 1) as 1 | 2 | 3;
      const galleryOrder = Math.floor(idx / 3) + 1;
      const showInRing = n <= 7;
      return {
        editionYear: 2025,
        imageUrl: `/images/gallery-${n}.webp`,
        altText: `FIT Sixes tournament moment ${n}`,
        galleryColumn,
        galleryOrder,
        showInRing,
        ringOrder: showInRing ? n : null,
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
        backgroundImageUrl: '/images/stat-undergraduates.webp',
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
        backgroundImageUrl: '/images/stat-matches.webp',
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
        backgroundImageUrl: '/images/stat-companies.webp',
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
}
