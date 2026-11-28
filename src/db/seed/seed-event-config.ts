import { eq } from 'drizzle-orm';
import { db } from '../index.js';
import { eventConfigs, type DivisionsConfig } from '../schema/index.js';

const DEFAULT_DIVISIONS_CONFIG: DivisionsConfig = {
  MENS_INDUSTRY: {
    enabled: true,
    label: "Men's Industry",
    feeAmountLkr: 25000,
    maxTeams: 32,
    minSquadSize: 6,
    maxSquadSize: 8,
    oversPerInnings: 5,
  },
  WOMENS_INDUSTRY: {
    enabled: true,
    label: "Women's Industry",
    feeAmountLkr: 20000,
    maxTeams: 16,
    minSquadSize: 6,
    maxSquadSize: 8,
    oversPerInnings: 5,
  },
  MENS_UNIVERSITY: {
    enabled: true,
    label: "Men's University",
    feeAmountLkr: 10000,
    maxTeams: 32,
    minSquadSize: 6,
    maxSquadSize: 8,
    oversPerInnings: 5,
  },
  WOMENS_UNIVERSITY: {
    enabled: true,
    label: "Women's University",
    feeAmountLkr: 8000,
    maxTeams: 16,
    minSquadSize: 6,
    maxSquadSize: 8,
    oversPerInnings: 5,
  },
};

const DEFAULT_HOW_TO_REGISTER_MD = `## How to Register for FIT Sixes 2K26

1. **Create a Captain Account:** Sign up and verify your email address.
2. **Build Your Squad:** Enter your team details and register 6 playing members plus up to 2 substitutes.
3. **Complete Bank Transfer:** Transfer the applicable division entry fee and upload your deposit slip.
4. **Committee Verification:** Our organizing committee will verify your slip and confirm your slot via email.
`;

export async function seedEventConfig(adminUserId: string): Promise<void> {
  const existing = await db
    .select({ id: eventConfigs.id })
    .from(eventConfigs)
    .where(eq(eventConfigs.editionYear, 2026))
    .limit(1);

  if (existing[0]) {
    console.log('[seed] Event config for 2026 already exists');
    return;
  }

  await db.insert(eventConfigs).values({
    editionYear: 2026,
    eventName: 'FIT Sixes 2K26',
    eventStartAt: null,
    timezone: 'Asia/Colombo',
    heroBadgeText: 'Date announcing soon',
    isPreviewMode: true,
    previewNoticeText: 'Design preview, not the live site',
    registrationOpenAt: null,
    registrationCloseAt: null,
    squadLockAt: null,
    partnerSectionLabel: 'Our 2025 partners',
    partnerDisplayYear: 2025,
    venueName: 'University of Moratuwa Grounds',
    venueMapUrl: null,
    contactEmail: 'info@fitsixes.lk',
    contactPhone: '+94770000000',
    divisionsConfig: DEFAULT_DIVISIONS_CONFIG,
    howToRegisterMd: DEFAULT_HOW_TO_REGISTER_MD,
    isActive: true,
    updatedBy: adminUserId,
  });

  console.log('[seed] Created default 2026 event_configs row');
}
