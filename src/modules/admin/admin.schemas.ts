import { z } from 'zod';
import { PAGINATION_DEFAULTS, USER_ROLES } from '../../config/constants.js';
import { divisionEnum, teamStatusEnum } from '../../db/enums.js';

const booleanField = z.preprocess((value) => {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  return value;
}, z.boolean());

const optionalNullableIntField = z.preprocess((value) => {
  if (value === '' || value === undefined) {
    return undefined;
  }
  return value;
}, z.coerce.number().int().min(0).max(32767).nullable().optional());

const optionalNullableStringField = (maxLength: number) =>
  z.preprocess(
    (value) => (value === '' ? null : value),
    z.string().trim().max(maxLength).nullable().optional(),
  );

const isoDatetimeSchema = z.string().datetime({ offset: true });

const SAFE_RELATIVE_IMAGE_PATH_REGEX = /^\/images\/[^\s?#]+(?:\?[^\s#]*)?$/;

function isValidAssetUrl(value: string): boolean {
  const lower = value.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:')) {
    return false;
  }

  if (value.startsWith('/')) {
    if (
      value.startsWith('//') ||
      value.includes('//') ||
      value.includes('..') ||
      value.includes('\\') ||
      !value.startsWith('/images/')
    ) {
      return false;
    }
    return SAFE_RELATIVE_IMAGE_PATH_REGEX.test(value);
  }

  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const assetUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(isValidAssetUrl, {
    message: 'Must be a valid http(s):// URL or a safe /images/... path',
  });

export const winnerIdParamsSchema = z.object({
  winnerId: z.string().uuid(),
});

export const partnerIdParamsSchema = z.object({
  partnerId: z.string().uuid(),
});

export const mediaIdParamsSchema = z.object({
  mediaId: z.string().uuid(),
});

export const statIdParamsSchema = z.object({
  statId: z.string().uuid(),
});

export const announcementIdParamsSchema = z.object({
  announcementId: z.string().uuid(),
});

export const userIdParamsSchema = z.object({
  userId: z.string().uuid(),
});

export const divisionRuleSchema = z
  .object({
    enabled: z.boolean().default(true),
    label: z.string().trim().min(1).max(80),
    feeAmountLkr: z.number().int().min(0),
    maxTeams: z.number().int().min(1),
    minSquadSize: z.number().int().min(6).max(12).default(6),
    maxSquadSize: z.number().int().min(6).max(12).default(8),
    oversPerInnings: z.number().int().min(1).max(10).default(5),
    allowWaitlist: z.boolean().optional(),
  })
  .refine((val) => val.maxSquadSize >= val.minSquadSize, {
    message: 'maxSquadSize must be greater than or equal to minSquadSize',
    path: ['maxSquadSize'],
  });

export const divisionsConfigSchema = z.object({
  MENS_INDUSTRY: divisionRuleSchema.optional(),
  WOMENS_INDUSTRY: divisionRuleSchema.optional(),
  MENS_UNIVERSITY: divisionRuleSchema.optional(),
  WOMENS_UNIVERSITY: divisionRuleSchema.optional(),
});

export const updateEventConfigSchema = z.object({
  eventName: z.string().trim().min(1).max(120).optional(),
  eventStartAt: isoDatetimeSchema.nullable().optional(),
  timezone: z.string().trim().min(1).max(40).optional(),
  heroBadgeText: z.string().trim().min(1).max(80).optional(),
  isPreviewMode: z.boolean().optional(),
  previewNoticeText: z.string().trim().min(1).max(120).optional(),
  registrationOpenAt: isoDatetimeSchema.nullable().optional(),
  registrationCloseAt: isoDatetimeSchema.nullable().optional(),
  squadLockAt: isoDatetimeSchema.nullable().optional(),
  partnerSectionLabel: z.string().trim().min(1).max(80).optional(),
  partnerDisplayYear: z.coerce.number().int().min(2018).max(2100).optional(),
  venueName: z.string().trim().max(160).nullable().optional(),
  venueMapUrl: z.string().trim().url().nullable().optional(),
  contactEmail: z.string().trim().email().max(255).nullable().optional(),
  contactPhone: z.string().trim().max(30).nullable().optional(),
  divisionsConfig: divisionsConfigSchema.optional(),
  howToRegisterMd: z.string().optional(),
});

export const drawOpponentSchema = z.object({ teamId: z.string().uuid() });
export const drawMatchIdParamsSchema = z.object({ matchId: z.string().uuid() });
export const resetDrawQuerySchema = z.object({ division: z.enum(divisionEnum.enumValues) });

export const createWinnerSchema = z.object({
  editionYear: z.coerce.number().int().min(2018).max(2100),
  division: z.enum(['MENS', 'WOMENS']),
  title: z.string().trim().min(1).max(100),
  teamName: z.string().trim().min(1).max(120),
  runnerUpTeamName: z.string().trim().min(1).max(120).nullable().optional(),
  imageUrl: assetUrlSchema,
  sortOrder: z.coerce.number().int().min(0).max(32767).default(0),
  isPublished: z.boolean().default(true),
});

export const updateWinnerSchema = createWinnerSchema.partial();

export const createPartnerSchema = z.object({
  editionYear: z.coerce.number().int().min(2018).max(2100),
  name: z.string().trim().min(1).max(120),
  tier: z.enum(['PLATINUM', 'GOLD', 'SILVER', 'BRONZE', 'MEDIA', 'OTHER']),
  logoUrl: assetUrlSchema,
  websiteUrl: z.string().trim().url().nullable().optional(),
  darkBackground: z.boolean().default(false),
  sortOrder: z.coerce.number().int().min(0).max(32767).default(0),
  isPublished: z.boolean().default(true),
});

export const updatePartnerSchema = createPartnerSchema.partial();

export const presignMediaSchema = z.object({
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']),
  contentLength: z.coerce.number().int().positive(),
  keyPrefix: z.string().trim().min(1).max(80).optional(),
});

export const createMediaMetadataSchema = z.object({
  editionYear: z.coerce.number().int().min(2018).max(2100).default(2026),
  altText: z.string().trim().min(1).max(180),
  caption: optionalNullableStringField(300),
  galleryColumn: z.coerce.number().int().min(1).max(3),
  galleryOrder: z.coerce.number().int().min(0).max(32767).default(0),
  showInRing: booleanField.default(false),
  ringOrder: optionalNullableIntField,
  isPublished: booleanField.default(true),
});

export const createMediaSchema = createMediaMetadataSchema.extend({
  stagingKey: z.string().trim().min(1).max(500),
});

export const updateMediaSchema = z.object({
  editionYear: z.coerce.number().int().min(2018).max(2100).optional(),
  altText: z.string().trim().min(1).max(180).optional(),
  caption: z.string().trim().max(300).nullable().optional(),
  galleryColumn: z.coerce.number().int().min(1).max(3).optional(),
  galleryOrder: z.coerce.number().int().min(0).max(32767).optional(),
  showInRing: z.boolean().optional(),
  ringOrder: z.coerce.number().int().min(0).max(32767).nullable().optional(),
  isPublished: z.boolean().optional(),
});

export const updateStatSchema = z.object({
  label: z.string().trim().min(1).max(60).optional(),
  manualValue: z.coerce.number().int().min(0).optional(),
  suffix: z.string().trim().max(8).optional(),
  backgroundImageUrl: assetUrlSchema.optional(),
  mode: z.enum(['MANUAL', 'AUTO_COMPUTED']).optional(),
  computedSource: z.enum(['PARTICIPANTS', 'MATCHES', 'ORGANIZATIONS']).nullable().optional(),
  sortOrder: z.coerce.number().int().min(0).max(32767).optional(),
  isPublished: z.boolean().optional(),
});

export const createAnnouncementSchema = z.object({
  title: z.string().trim().min(1).max(140),
  body: z.string().trim().min(1),
  severity: z.enum(['INFO', 'WARNING', 'URGENT']).default('INFO'),
  targetAudience: z.enum(['ALL', 'CAPTAINS', 'PUBLIC']).default('ALL'),
  isPinned: z.boolean().default(false),
  publishedAt: isoDatetimeSchema.nullable().optional(),
  expiresAt: isoDatetimeSchema.nullable().optional(),
});

export const updateAnnouncementSchema = createAnnouncementSchema.partial();

export const updateUserPartnerSchema = z.object({
  isPartner: z.boolean(),
});

export const updateUserRoleSchema = z.object({
  role: z.enum(USER_ROLES),
});

export const auditLogsQuerySchema = z.object({
  actorId: z.string().uuid().optional(),
  entityType: z.string().trim().min(1).max(40).optional(),
  action: z.string().trim().min(1).max(60).optional(),
  page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.PAGE),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGINATION_DEFAULTS.MAX_LIMIT)
    .default(PAGINATION_DEFAULTS.LIMIT),
});

const optionalEmptyToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

export const teamIdParamsSchema = z.object({
  teamId: z.string().uuid(),
});

export const adminTeamsQuerySchema = z.object({
  status: optionalEmptyToUndefined(z.enum(teamStatusEnum.enumValues)),
  division: optionalEmptyToUndefined(z.enum(divisionEnum.enumValues)),
  editionYear: optionalEmptyToUndefined(z.coerce.number().int().min(2018).max(2100)),
  hasPendingChanges: optionalEmptyToUndefined(booleanField),
  search: optionalEmptyToUndefined(z.string().trim().min(1).max(120)),
  page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.PAGE),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGINATION_DEFAULTS.MAX_LIMIT)
    .default(PAGINATION_DEFAULTS.LIMIT),
  sort: optionalEmptyToUndefined(z.string().trim().min(1).max(40)),
});

export const adminWinnersQuerySchema = z.object({
  year: optionalEmptyToUndefined(z.coerce.number().int().min(2018).max(2100)),
  division: optionalEmptyToUndefined(z.enum(['MENS', 'WOMENS'])),
  isPublished: optionalEmptyToUndefined(booleanField),
  page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.PAGE),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGINATION_DEFAULTS.MAX_LIMIT)
    .default(PAGINATION_DEFAULTS.LIMIT),
  sort: optionalEmptyToUndefined(z.string().trim().min(1).max(40)),
});

export const adminPartnersQuerySchema = z.object({
  year: optionalEmptyToUndefined(z.coerce.number().int().min(2018).max(2100)),
  tier: optionalEmptyToUndefined(
    z.enum(['PLATINUM', 'GOLD', 'SILVER', 'BRONZE', 'MEDIA', 'OTHER']),
  ),
  isPublished: optionalEmptyToUndefined(booleanField),
  page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.PAGE),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGINATION_DEFAULTS.MAX_LIMIT)
    .default(PAGINATION_DEFAULTS.LIMIT),
  sort: optionalEmptyToUndefined(z.string().trim().min(1).max(40)),
});

export const adminMediaQuerySchema = z.object({
  year: optionalEmptyToUndefined(z.coerce.number().int().min(2018).max(2100)),
  galleryColumn: optionalEmptyToUndefined(z.coerce.number().int().min(1).max(3)),
  showInRing: optionalEmptyToUndefined(booleanField),
  isPublished: optionalEmptyToUndefined(booleanField),
  page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.PAGE),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGINATION_DEFAULTS.MAX_LIMIT)
    .default(PAGINATION_DEFAULTS.LIMIT),
  sort: optionalEmptyToUndefined(z.string().trim().min(1).max(40)),
});

export const adminAnnouncementsQuerySchema = z.object({
  targetAudience: optionalEmptyToUndefined(z.enum(['ALL', 'CAPTAINS', 'PUBLIC'])),
  severity: optionalEmptyToUndefined(z.enum(['INFO', 'WARNING', 'URGENT'])),
  page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.PAGE),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGINATION_DEFAULTS.MAX_LIMIT)
    .default(PAGINATION_DEFAULTS.LIMIT),
  sort: optionalEmptyToUndefined(z.string().trim().min(1).max(40)),
});

export const adminUsersQuerySchema = z.object({
  role: optionalEmptyToUndefined(z.enum(USER_ROLES)),
  isActive: optionalEmptyToUndefined(booleanField),
  search: optionalEmptyToUndefined(z.string().trim().min(1).max(120)),
  page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.PAGE),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGINATION_DEFAULTS.MAX_LIMIT)
    .default(PAGINATION_DEFAULTS.LIMIT),
  sort: optionalEmptyToUndefined(z.string().trim().min(1).max(40)),
});

export const UPLOAD_FOLDERS = ['winners', 'partners', 'stats'] as const;
export type UploadFolder = (typeof UPLOAD_FOLDERS)[number];

export const presignUploadSchema = z
  .object({
    contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml']),
    contentLength: z.coerce.number().int().positive(),
    folder: z.enum(UPLOAD_FOLDERS),
  })
  .superRefine((value, ctx) => {
    if (value.contentType === 'image/svg+xml' && value.folder !== 'partners') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['contentType'],
        message: 'SVG uploads are only permitted for the partners folder',
      });
    }
  });

export const finalizeUploadMultipartSchema = z.object({
  folder: z.enum(UPLOAD_FOLDERS),
});

export const finalizeUploadStagingSchema = finalizeUploadMultipartSchema.extend({
  stagingKey: z.string().trim().min(1).max(500),
});

export const reviewTeamSchema = z
  .object({
    decision: z.enum(['APPROVE', 'REQUEST_CHANGES', 'REJECT', 'WAITLIST']),
    slipId: z.string().uuid().optional(),
    notes: z.string().trim().max(2000).optional(),
  })
  .superRefine((value, ctx) => {
    if (
      (value.decision === 'REQUEST_CHANGES' || value.decision === 'REJECT') &&
      (!value.notes || value.notes.trim().length === 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['notes'],
        message: `Reviewer notes are required when decision is ${value.decision}`,
      });
    }
  });

export const reviewTeamChangesSchema = z
  .object({
    decision: z.enum(['ACCEPT', 'DECLINE']),
    /** The request the admin looked at; newer edits by the captain are not accepted unseen. */
    requestedAt: z.string().datetime(),
    notes: z.string().trim().max(2000).optional(),
  })
  .refine((value) => value.decision === 'ACCEPT' || Boolean(value.notes), {
    path: ['notes'],
    message: 'Notes are required when declining changes',
  });

export type ReviewTeamChangesBody = z.infer<typeof reviewTeamChangesSchema>;
export type UpdateEventConfigBody = z.infer<typeof updateEventConfigSchema>;
export type DrawOpponentBody = z.infer<typeof drawOpponentSchema>;
export type DrawMatchIdParams = z.infer<typeof drawMatchIdParamsSchema>;
export type ResetDrawQuery = z.infer<typeof resetDrawQuerySchema>;
export type CreateWinnerBody = z.infer<typeof createWinnerSchema>;
export type UpdateWinnerBody = z.infer<typeof updateWinnerSchema>;
export type CreatePartnerBody = z.infer<typeof createPartnerSchema>;
export type UpdatePartnerBody = z.infer<typeof updatePartnerSchema>;
export type PresignMediaBody = z.infer<typeof presignMediaSchema>;
export type CreateMediaMetadataBody = z.infer<typeof createMediaMetadataSchema>;
export type CreateMediaBody = z.infer<typeof createMediaSchema>;
export type UpdateMediaBody = z.infer<typeof updateMediaSchema>;
export type UpdateStatBody = z.infer<typeof updateStatSchema>;
export type CreateAnnouncementBody = z.infer<typeof createAnnouncementSchema>;
export type UpdateAnnouncementBody = z.infer<typeof updateAnnouncementSchema>;
export type UpdateUserPartnerBody = z.infer<typeof updateUserPartnerSchema>;
export type UpdateUserRoleBody = z.infer<typeof updateUserRoleSchema>;
export type AuditLogsQuery = z.infer<typeof auditLogsQuerySchema>;
export type TeamIdParams = z.infer<typeof teamIdParamsSchema>;
export type AdminTeamsQuery = z.infer<typeof adminTeamsQuerySchema>;
export type AdminWinnersQuery = z.infer<typeof adminWinnersQuerySchema>;
export type AdminPartnersQuery = z.infer<typeof adminPartnersQuerySchema>;
export type AdminMediaQuery = z.infer<typeof adminMediaQuerySchema>;
export type AdminAnnouncementsQuery = z.infer<typeof adminAnnouncementsQuerySchema>;
export type AdminUsersQuery = z.infer<typeof adminUsersQuerySchema>;
export type PresignUploadBody = z.infer<typeof presignUploadSchema>;
export type FinalizeUploadMultipartBody = z.infer<typeof finalizeUploadMultipartSchema>;
export type FinalizeUploadStagingBody = z.infer<typeof finalizeUploadStagingSchema>;
export type ReviewTeamBody = z.infer<typeof reviewTeamSchema>;
