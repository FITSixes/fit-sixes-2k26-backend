import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';

const mockExecute = vi.fn();

vi.mock('../../src/db/index.js', () => {
  return {
    db: {
      execute: mockExecute,
    },
    withTransaction: vi.fn(),
    pingDatabase: async () => {
      await mockExecute();
    },
  };
});

const { buildApp } = await import('../../src/app.js');

describe('GET /api/v1/health', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns 200 OK with standard envelope and security headers when DB is reachable', async () => {
    mockExecute.mockResolvedValueOnce([{ '?column?': 1 }]);

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/health',
    });

    expect(response.statusCode).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-request-id']).toMatch(/^req_/);
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['x-content-type-options']).toBe('nosniff');

    const body = response.json();
    expect(body.data).toMatchObject({
      status: 'ok',
      db: 'connected',
    });
    expect(typeof body.data.timestamp).toBe('string');
    expect(body.meta.requestId).toBe(response.headers['x-request-id']);
  });

  it('returns 503 SERVICE_UNAVAILABLE error envelope when DB probe fails', async () => {
    mockExecute.mockRejectedValueOnce(new Error('Connection refused'));

    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/health',
    });

    expect(response.statusCode).toBe(503);
    expect(response.headers['cache-control']).toBe('no-store');

    const body = response.json();
    expect(body).toEqual({
      error: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'Database connectivity check failed',
        requestId: response.headers['x-request-id'],
      },
    });
  });

  it('returns 404 standard error envelope for unknown routes', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/non-existent-route',
    });

    expect(response.statusCode).toBe(404);
    const body = response.json();
    expect(body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route GET /api/v1/non-existent-route not found',
        requestId: response.headers['x-request-id'],
      },
    });
  });
});
