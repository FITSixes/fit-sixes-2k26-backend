import { PAGINATION_DEFAULTS } from '../config/constants.js';
import type { PaginationMeta } from './response.js';

export interface PaginationInput {
  page?: unknown;
  limit?: unknown;
}

export interface ParsedPagination {
  page: number;
  limit: number;
  offset: number;
}

export type SortDirection = 'asc' | 'desc';

export interface ParsedSort<T extends string> {
  field: T;
  direction: SortDirection;
}

function toPositiveInt(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const int = Math.floor(value);
    return int >= 1 ? int : fallback;
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    const parsed = Number.parseInt(value, 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      return parsed;
    }
  }
  return fallback;
}

export function parsePagination(
  input: PaginationInput = {},
  maxLimit: number = PAGINATION_DEFAULTS.MAX_LIMIT,
): ParsedPagination {
  const page = toPositiveInt(input.page, PAGINATION_DEFAULTS.PAGE);
  const rawLimit = toPositiveInt(input.limit, PAGINATION_DEFAULTS.LIMIT);
  const limit = Math.min(rawLimit, maxLimit);
  const offset = (page - 1) * limit;

  return { page, limit, offset };
}

export function parseSortOrder<T extends string>(
  sortParam: string | undefined,
  allowedFields: readonly T[],
  defaultField: T,
  defaultDirection: SortDirection = 'desc',
): ParsedSort<T> {
  if (!sortParam || sortParam.trim().length === 0) {
    return { field: defaultField, direction: defaultDirection };
  }

  const [rawField, rawDir] = sortParam.trim().split(':');
  const field = allowedFields.includes(rawField as T) ? (rawField as T) : defaultField;
  const normalizedDir = rawDir?.toLowerCase();
  const direction: SortDirection =
    normalizedDir === 'asc' || normalizedDir === 'desc' ? normalizedDir : defaultDirection;

  return { field, direction };
}

export function buildPaginationMeta(
  total: number,
  page: number,
  limit: number,
): PaginationMeta {
  const safeTotal = Math.max(0, total);
  return {
    page,
    limit,
    total: safeTotal,
    totalPages: safeTotal === 0 ? 0 : Math.ceil(safeTotal / limit),
  };
}

export interface PaginatedQueryOptions<T> {
  page: number;
  limit: number;
  fetchItems: (args: { limit: number; offset: number }) => Promise<T[]>;
  fetchCount: () => Promise<number>;
}

export async function paginatedQuery<T>(
  options: PaginatedQueryOptions<T>,
): Promise<{ items: T[]; pagination: PaginationMeta }> {
  const { page, limit, fetchItems, fetchCount } = options;
  const offset = (page - 1) * limit;

  const [items, total] = await Promise.all([
    fetchItems({ limit, offset }),
    fetchCount(),
  ]);

  return {
    items,
    pagination: buildPaginationMeta(total, page, limit),
  };
}
