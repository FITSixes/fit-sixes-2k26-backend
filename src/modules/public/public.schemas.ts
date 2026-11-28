import { z } from 'zod';
import { PAGINATION_DEFAULTS } from '../../config/constants.js';

const yearQueryField = z.coerce.number().int().min(2018).max(2100).optional();

export const publicWinnersQuerySchema = z.object({
  year: yearQueryField,
  division: z.enum(['MENS', 'WOMENS']).optional(),
  page: z.coerce.number().int().min(1).default(PAGINATION_DEFAULTS.PAGE),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGINATION_DEFAULTS.MAX_LIMIT)
    .default(PAGINATION_DEFAULTS.LIMIT),
  sort: z
    .string()
    .regex(/^(sortOrder|editionYear|createdAt):(asc|desc)$/i, {
      message: 'Sort must be sortOrder, editionYear, or createdAt followed by :asc or :desc',
    })
    .optional(),
});

export const publicPartnersQuerySchema = z.object({
  year: yearQueryField,
});

export const publicMediaQuerySchema = z.object({
  ringOnly: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  year: yearQueryField,
});

export const publicAnnouncementsQuerySchema = z.object({
  audience: z.enum(['PUBLIC', 'ALL']).optional(),
});

export type PublicWinnersQuery = z.infer<typeof publicWinnersQuerySchema>;
export type PublicPartnersQuery = z.infer<typeof publicPartnersQuerySchema>;
export type PublicMediaQuery = z.infer<typeof publicMediaQuerySchema>;
export type PublicAnnouncementsQuery = z.infer<typeof publicAnnouncementsQuerySchema>;
