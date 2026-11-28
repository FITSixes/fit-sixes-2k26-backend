import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = {
  FRONTEND_URL: 'https://fitsixes.lk',
  REVALIDATION_SECRET: '',
};

vi.mock('../../src/config/env.js', () => ({
  env: mockEnv,
}));

const { triggerRevalidation } = await import('../../src/services/revalidation.service.js');

describe('revalidation.service', () => {
  const mockFetch = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    mockEnv.FRONTEND_URL = 'https://fitsixes.lk';
    mockEnv.REVALIDATION_SECRET = '';
    vi.stubGlobal('fetch', mockFetch);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('gracefully no-ops when REVALIDATION_SECRET is unset', async () => {
    const result = await triggerRevalidation(['landing', 'winners']);

    expect(result).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('gracefully no-ops when FRONTEND_URL is empty', async () => {
    mockEnv.FRONTEND_URL = '   ';
    mockEnv.REVALIDATION_SECRET = 'super-secret';

    const result = await triggerRevalidation(['landing']);

    expect(result).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('gracefully no-ops when tags array is empty', async () => {
    mockEnv.REVALIDATION_SECRET = 'super-secret';

    const result = await triggerRevalidation([]);

    expect(result).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('posts deduplicated tags to FRONTEND_URL/api/revalidate with secret header', async () => {
    mockEnv.FRONTEND_URL = 'https://fitsixes.lk/';
    mockEnv.REVALIDATION_SECRET = 'reval-secret-123';
    mockFetch.mockResolvedValueOnce(new Response(JSON.stringify({ revalidated: true }), { status: 200 }));

    const result = await triggerRevalidation(['landing', 'winners', 'landing', '  ']);

    expect(result).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0]!;
    expect(url).toBe('https://fitsixes.lk/api/revalidate');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({
      'Content-Type': 'application/json',
      'x-revalidation-secret': 'reval-secret-123',
    });
    expect(JSON.parse(init.body)).toEqual({ tags: ['landing', 'winners'] });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('logs a warning and returns false without throwing on non-2xx responses', async () => {
    mockEnv.REVALIDATION_SECRET = 'reval-secret-123';
    mockFetch.mockResolvedValueOnce(new Response('Unauthorized', { status: 401 }));
    const logger = { warn: vi.fn(), error: vi.fn() };

    const result = await triggerRevalidation(['landing'], { logger });

    expect(result).toBe(false);
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('logs an error and does not throw when fetch rejects or times out', async () => {
    mockEnv.REVALIDATION_SECRET = 'reval-secret-123';
    mockFetch.mockRejectedValueOnce(new Error('Request timed out'));
    const logger = { warn: vi.fn(), error: vi.fn() };

    await expect(triggerRevalidation(['landing', 'media'], { logger })).resolves.toBe(false);

    expect(logger.error).toHaveBeenCalledTimes(1);
  });
});
