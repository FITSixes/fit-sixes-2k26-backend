import { z } from 'zod';
import { REGISTRATION_PLAN_CODES } from '../../config/registration-plans.js';

const PHONE_REGEX = /^\+?[0-9\s\-()]{7,30}$/;

const optionalNullablePhoneField = z.preprocess(
  (value) => (value === '' ? null : value),
  z
    .string()
    .trim()
    .regex(PHONE_REGEX, 'Please provide a valid phone number')
    .nullable()
    .optional(),
);

const optionalNullableTshirtSizeField = z.preprocess(
  (value) => (value === '' ? null : value),
  z.enum(['XS', 'S', 'M', 'L', 'XL', 'XXL']).nullable().optional(),
);

const optionalNullableJerseyNumberField = z.preprocess(
  (value) => (value === '' ? null : value),
  z.coerce.number().int().min(0).max(999).nullable().optional(),
);

export const divisionSchema = z.enum([
  'MENS_INDUSTRY',
  'WOMENS_INDUSTRY',
  'MENS_UNIVERSITY',
  'WOMENS_UNIVERSITY',
]);

export const playerRoleSchema = z.enum([
  'BATTER',
  'BOWLER',
  'ALL_ROUNDER',
  'WICKET_KEEPER',
]);

export const identifierTypeSchema = z.enum(['NIC', 'UNIVERSITY_ID', 'COMPANY_ID']);

export const tshirtSizeSchema = z.enum(['XS', 'S', 'M', 'L', 'XL', 'XXL']);

export const paymentMethodSchema = z.enum([
  'BANK_TRANSFER',
  'CASH_DEPOSIT',
  'ONLINE_TRANSFER',
]);

export const paymentSlipMimeTypeSchema = z.enum([
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

export const teamIdParamsSchema = z.object({
  teamId: z.string().uuid(),
});

export const slipIdParamsSchema = z.object({
  slipId: z.string().uuid(),
});

export const createTeamSchema = z.object({
  division: divisionSchema,
  teamName: z
    .string()
    .trim()
    .min(2, 'Team name must be at least 2 characters')
    .max(100, 'Team name must be at most 100 characters'),
  organizationName: z
    .string()
    .trim()
    .min(2, 'Organization name must be at least 2 characters')
    .max(150, 'Organization name must be at most 150 characters'),
  captainName: z
    .string()
    .trim()
    .min(2, 'Captain name must be at least 2 characters')
    .max(120, 'Captain name must be at most 120 characters'),
  captainEmail: z
    .string()
    .trim()
    .email('Please provide a valid captain email address')
    .max(255, 'Email address must be at most 255 characters')
    .transform((value) => value.toLowerCase()),
  captainPhone: z
    .string()
    .trim()
    .regex(PHONE_REGEX, 'Please provide a valid captain phone number'),
  viceCaptainPhone: optionalNullablePhoneField,
});

const planTeamSchema = createTeamSchema.omit({ organizationName: true }).extend({
  division: z.enum(['MENS_INDUSTRY', 'WOMENS_INDUSTRY']),
});

export const createPlanRegistrationSchema = z.object({
  plan: z.enum(REGISTRATION_PLAN_CODES),
  organizationName: createTeamSchema.shape.organizationName,
  teams: z.array(planTeamSchema).min(1).max(4),
});

/** Moves a registration to another plan: the teams it keeps plus the new ones must match the plan. */
export const changePlanRegistrationSchema = z.object({
  plan: z.enum(REGISTRATION_PLAN_CODES),
  keepTeamIds: z.array(z.string().uuid()).max(4),
  teams: z.array(planTeamSchema).max(4),
});

export const updateTeamSchema = z.object({
  teamName: z
    .string()
    .trim()
    .min(2, 'Team name must be at least 2 characters')
    .max(100, 'Team name must be at most 100 characters')
    .optional(),
  organizationName: z
    .string()
    .trim()
    .min(2, 'Organization name must be at least 2 characters')
    .max(150, 'Organization name must be at most 150 characters')
    .optional(),
  captainName: z
    .string()
    .trim()
    .min(2, 'Captain name must be at least 2 characters')
    .max(120, 'Captain name must be at most 120 characters')
    .optional(),
  captainEmail: z
    .string()
    .trim()
    .email('Please provide a valid captain email address')
    .max(255, 'Email address must be at most 255 characters')
    .transform((value) => value.toLowerCase())
    .optional(),
  captainPhone: z
    .string()
    .trim()
    .regex(PHONE_REGEX, 'Please provide a valid captain phone number')
    .optional(),
  viceCaptainPhone: optionalNullablePhoneField,
});

export const playerInputSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'Player name must be at least 2 characters')
    .max(120, 'Player name must be at most 120 characters'),
  role: playerRoleSchema,
  isCaptain: z.boolean().default(false),
  isSubstitute: z.boolean().default(false),
  identifierType: identifierTypeSchema,
  /** Empty while the ID is not known yet. */
  identifierNumber: z
    .string()
    .trim()
    .max(40, 'Identifier number must be at most 40 characters')
    .refine((value) => value === '' || value.length >= 3, {
      message: 'Identifier number must be at least 3 characters',
    })
    .transform((value) => value.toUpperCase())
    .default(''),
  jerseyNumber: optionalNullableJerseyNumberField,
  tshirtSize: optionalNullableTshirtSizeField,
});

/** A squad may be saved incomplete; only its upper limits are enforced. */
export const putPlayersSchema = z
  .object({
    players: z
      .array(playerInputSchema)
      .min(1, 'Squad must include at least 1 player')
      .max(8, 'Squad can include at most 8 players'),
  })
  .superRefine((data, ctx) => {
    const captainCount = data.players.filter((player) => player.isCaptain).length;
    if (captainCount > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Squad can have only 1 captain',
        path: ['players'],
      });
    }

    const substituteCount = data.players.filter((player) => player.isSubstitute).length;
    const playingCount = data.players.length - substituteCount;
    if (substituteCount > 2 || playingCount > 6) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Squad can have at most 6 playing members and 2 substitutes',
        path: ['players'],
      });
    }

    const seenIdentifiers = new Set<string>();
    data.players.forEach((player, index) => {
      const normalized = player.identifierNumber;
      if (!normalized) return;
      if (seenIdentifiers.has(normalized)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate player identifier "${normalized}" within squad`,
          path: ['players', index, 'identifierNumber'],
        });
      }
      seenIdentifiers.add(normalized);
    });
  });

export const presignSlipSchema = z.object({
  contentType: paymentSlipMimeTypeSchema,
  contentLength: z.coerce.number().int().positive('contentLength must be greater than 0'),
});

export const attachSlipMetadataSchema = z.object({
  bankName: z
    .string()
    .trim()
    .min(2, 'Bank name must be at least 2 characters')
    .max(100, 'Bank name must be at most 100 characters'),
  paymentMethod: paymentMethodSchema,
  referenceNumber: z
    .string()
    .trim()
    .min(2, 'Reference number must be at least 2 characters')
    .max(100, 'Reference number must be at most 100 characters'),
  paidAmountLkr: z.coerce
    .number()
    .int('Paid amount must be a whole LKR amount')
    .positive('Paid amount must be greater than 0')
    .max(2_147_483_647, 'Paid amount exceeds supported limit'),
  paidAt: z.string().datetime({ offset: true }),
});

export const attachSlipSchema = attachSlipMetadataSchema.extend({
  stagingKey: z
    .string()
    .trim()
    .min(1, 'stagingKey is required')
    .max(500, 'stagingKey must be at most 500 characters'),
});

export type TeamIdParams = z.infer<typeof teamIdParamsSchema>;
export type SlipIdParams = z.infer<typeof slipIdParamsSchema>;
export type CreateTeamBody = z.infer<typeof createTeamSchema>;
export type CreatePlanRegistrationBody = z.infer<typeof createPlanRegistrationSchema>;
export type ChangePlanRegistrationBody = z.infer<typeof changePlanRegistrationSchema>;
export type UpdateTeamBody = z.infer<typeof updateTeamSchema>;
export type PlayerInput = z.infer<typeof playerInputSchema>;
export type PutPlayersBody = z.infer<typeof putPlayersSchema>;
export type PresignSlipBody = z.infer<typeof presignSlipSchema>;
export type AttachSlipMetadataBody = z.infer<typeof attachSlipMetadataSchema>;
export type AttachSlipBody = z.infer<typeof attachSlipSchema>;
