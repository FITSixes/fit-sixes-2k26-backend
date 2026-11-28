import type { FastifyReply } from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import {
  buildPaginatedBody,
  buildSuccessBody,
  created,
  paginated,
  success,
} from '../../src/lib/response.js';

function createMockReply(requestId = 'req_test123') {
  const send = vi.fn().mockReturnThis();
  const code = vi.fn().mockImplementation(() => ({ send }));
  const reply = {
    code,
    send,
    request: { requestId },
  } as unknown as FastifyReply;

  return { reply, code, send };
}

describe('response envelope helpers', () => {
  it('buildSuccessBody wraps data with requestId and ISO timestamp', () => {
    const body = buildSuccessBody({ ok: true }, 'req_abc');
    expect(body.data).toEqual({ ok: true });
    expect(body.meta.requestId).toBe('req_abc');
    expect(() => new Date(body.meta.timestamp).toISOString()).not.toThrow();
  });

  it('buildPaginatedBody wraps array, pagination, and meta', () => {
    const pagination = { page: 1, limit: 20, total: 50, totalPages: 3 };
    const body = buildPaginatedBody([{ id: '1' }], pagination, 'req_pag');
    expect(body.data).toEqual([{ id: '1' }]);
    expect(body.pagination).toEqual(pagination);
    expect(body.meta.requestId).toBe('req_pag');
  });

  it('success() sends 200 by default and created() sends 201', () => {
    const mock200 = createMockReply('req_200');
    success(mock200.reply, { status: 'ok' });
    expect(mock200.code).toHaveBeenCalledWith(200);
    expect(mock200.send).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { status: 'ok' },
        meta: expect.objectContaining({ requestId: 'req_200' }),
      }),
    );

    const mock201 = createMockReply('req_201');
    created(mock201.reply, { id: 'new-1' });
    expect(mock201.code).toHaveBeenCalledWith(201);
    expect(mock201.send).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { id: 'new-1' },
        meta: expect.objectContaining({ requestId: 'req_201' }),
      }),
    );
  });

  it('paginated() sends 200 with pagination metadata', () => {
    const mock = createMockReply('req_list');
    const pagination = { page: 2, limit: 10, total: 15, totalPages: 2 };
    paginated(mock.reply, ['a', 'b'], pagination);
    expect(mock.code).toHaveBeenCalledWith(200);
    expect(mock.send).toHaveBeenCalledWith(
      expect.objectContaining({
        data: ['a', 'b'],
        pagination,
        meta: expect.objectContaining({ requestId: 'req_list' }),
      }),
    );
  });
});
