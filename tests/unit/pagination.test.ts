import { describe, expect, it } from 'vitest';
import { PAGINATION_DEFAULTS } from '../../src/config/constants.js';
import {
  buildPaginationMeta,
  paginatedQuery,
  parsePagination,
  parseSortOrder,
} from '../../src/lib/pagination.js';

describe('pagination utilities', () => {
  describe('parsePagination', () => {
    it('uses defaults when no params are provided', () => {
      expect(parsePagination()).toEqual({
        page: PAGINATION_DEFAULTS.PAGE,
        limit: PAGINATION_DEFAULTS.LIMIT,
        offset: 0,
      });
    });

    it('parses valid numeric strings and computes offset', () => {
      expect(parsePagination({ page: '3', limit: '15' })).toEqual({
        page: 3,
        limit: 15,
        offset: 30,
      });
    });

    it('clamps limit to maxLimit and falls back on invalid values', () => {
      expect(parsePagination({ page: '-2', limit: '500' })).toEqual({
        page: 1,
        limit: PAGINATION_DEFAULTS.MAX_LIMIT,
        offset: 0,
      });

      expect(parsePagination({ page: 'abc', limit: 0 })).toEqual({
        page: 1,
        limit: PAGINATION_DEFAULTS.LIMIT,
        offset: 0,
      });
    });
  });

  describe('parseSortOrder', () => {
    const allowed = ['createdAt', 'editionYear', 'sortOrder'] as const;

    it('returns defaults when sort param is omitted', () => {
      expect(parseSortOrder(undefined, allowed, 'createdAt', 'desc')).toEqual({
        field: 'createdAt',
        direction: 'desc',
      });
    });

    it('parses valid field and direction', () => {
      expect(parseSortOrder('editionYear:asc', allowed, 'createdAt', 'desc')).toEqual({
        field: 'editionYear',
        direction: 'asc',
      });
    });

    it('falls back to default field/direction on disallowed inputs', () => {
      expect(parseSortOrder('passwordHash:invalid', allowed, 'createdAt', 'desc')).toEqual({
        field: 'createdAt',
        direction: 'desc',
      });
    });
  });

  describe('buildPaginationMeta', () => {
    it('computes totalPages accurately including zero total', () => {
      expect(buildPaginationMeta(0, 1, 20)).toEqual({
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
      });

      expect(buildPaginationMeta(64, 2, 20)).toEqual({
        page: 2,
        limit: 20,
        total: 64,
        totalPages: 4,
      });
    });
  });

  describe('paginatedQuery', () => {
    it('runs items and count queries and returns formatted pagination', async () => {
      const result = await paginatedQuery({
        page: 2,
        limit: 10,
        fetchItems: async ({ limit, offset }) => {
          expect(limit).toBe(10);
          expect(offset).toBe(10);
          return ['item-11', 'item-12'];
        },
        fetchCount: async () => 22,
      });

      expect(result).toEqual({
        items: ['item-11', 'item-12'],
        pagination: {
          page: 2,
          limit: 10,
          total: 22,
          totalPages: 3,
        },
      });
    });
  });
});
