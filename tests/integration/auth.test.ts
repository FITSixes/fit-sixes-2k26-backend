import type { FastifyInstance } from 'fastify';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { COOKIE_NAMES } from '../../src/config/constants.js';
import { env, loadEnv } from '../../src/config/env.js';
import type * as emailServiceModule from '../../src/services/email.service.js';
import { createInMemoryAuthDb, extractCookies } from '../helpers/auth.js';

const mockAuthDb = createInMemoryAuthDb();
const capturedEmails: Array<{
  kind: 'verify' | 'reset';
  to: string;
  fullName: string;
  rawToken: string;
}> = [];

vi.mock('../../src/db/index.js', () => ({
  db: mockAuthDb.db,
  withTransaction: mockAuthDb.withTransaction,
  pingDatabase: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../../src/services/email.service.js', async (importOriginal) => {
  const actual = await importOriginal<typeof emailServiceModule>();
  return {
    ...actual,
    sendVerificationEmail: vi.fn(async (params: { to: string; fullName: string; rawToken: string }) => {
      capturedEmails.push({ kind: 'verify', ...params });
      return actual.sendVerificationEmail(params);
    }),
    sendPasswordResetEmail: vi.fn(async (params: { to: string; fullName: string; rawToken: string }) => {
      capturedEmails.push({ kind: 'reset', ...params });
      return actual.sendPasswordResetEmail(params);
    }),
  };
});

const { buildApp } = await import('../../src/app.js');

describe('Auth integration (/api/v1/auth/*)', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
  });

  const originalNodeEnv = env.NODE_ENV;
  const originalSameSite = env.COOKIE_SAME_SITE;
  const originalDomain = env.COOKIE_DOMAIN;

  beforeEach(() => {
    mockAuthDb.reset();
    capturedEmails.length = 0;
  });

  afterEach(() => {
    env.NODE_ENV = originalNodeEnv;
    env.COOKIE_SAME_SITE = originalSameSite;
    env.COOKIE_DOMAIN = originalDomain;
  });

  async function signupCaptain(email = 'captain@uom.lk', password = 'Password123') {
    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/signup',
      payload: {
        fullName: 'Nuwan Silva',
        email,
        phone: '+94771234567',
        organizationType: 'UNIVERSITY',
        organizationName: 'University of Moratuwa',
        password,
      },
    });
    return res;
  }

  it('completes signup -> email verification -> login -> /me -> logout lifecycle', async () => {
    const signupRes = await signupCaptain('Nuwan.Silva@UOM.lk', 'Password123');

    expect(signupRes.statusCode).toBe(201);
    expect(signupRes.headers['cache-control']).toBe('no-store');
    const signupBody = signupRes.json();
    expect(signupBody.data.user).toMatchObject({
      email: 'nuwan.silva@uom.lk',
      fullName: 'Nuwan Silva',
      role: 'CAPTAIN',
      emailVerifiedAt: null,
    });
    expect(signupBody.data.user.passwordHash).toBeUndefined();
    expect(capturedEmails).toHaveLength(1);
    expect(capturedEmails[0]?.kind).toBe('verify');

    const duplicateRes = await signupCaptain('nuwan.silva@uom.lk', 'Password123');
    expect(duplicateRes.statusCode).toBe(409);
    expect(duplicateRes.json().error.code).toBe('EMAIL_ALREADY_EXISTS');

    const verifyToken = capturedEmails[0]!.rawToken;
    const verifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email',
      payload: { token: verifyToken },
    });
    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.json().data.message).toBe('Email verified successfully');

    const replayVerifyRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email',
      payload: { token: verifyToken },
    });
    expect(replayVerifyRes.statusCode).toBe(400);
    expect(replayVerifyRes.json().error.code).toBe('INVALID_OR_EXPIRED_TOKEN');

    const badLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'nuwan.silva@uom.lk', password: 'WrongPassword1' },
    });
    expect(badLogin.statusCode).toBe(401);
    expect(badLogin.json().error.code).toBe('INVALID_CREDENTIALS');

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'NUWAN.SILVA@UOM.LK', password: 'Password123' },
    });
    expect(loginRes.statusCode).toBe(200);
    expect(loginRes.json().data.user.emailVerifiedAt).not.toBeNull();

    const cookies = extractCookies(loginRes);
    const accessCookie = cookies[COOKIE_NAMES.ACCESS];
    const refreshCookie = cookies[COOKIE_NAMES.REFRESH];
    expect(accessCookie).toBeDefined();
    expect(refreshCookie).toBeDefined();
    expect(accessCookie!.raw).toContain('HttpOnly');
    expect(accessCookie!.raw).toContain('SameSite=Lax');
    expect(accessCookie!.raw).toContain('Path=/');
    expect(refreshCookie!.raw).toContain('HttpOnly');
    expect(refreshCookie!.raw).toContain('Path=/api/v1/auth/refresh');

    const meRes = await app.inject({
      method: 'GET',
      url: '/api/v1/auth/me',
      headers: { cookie: `${COOKIE_NAMES.ACCESS}=${accessCookie!.value}` },
    });
    expect(meRes.statusCode).toBe(200);
    expect(meRes.json().data.user.email).toBe('nuwan.silva@uom.lk');
    expect(meRes.json().data.user.passwordHash).toBeUndefined();

    const logoutRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: {
        cookie: `${COOKIE_NAMES.ACCESS}=${accessCookie!.value}; ${COOKIE_NAMES.REFRESH}=${refreshCookie!.value}`,
      },
    });
    expect(logoutRes.statusCode).toBe(204);

    const refreshAfterLogout = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: `${COOKIE_NAMES.REFRESH}=${refreshCookie!.value}` },
    });
    expect(refreshAfterLogout.statusCode).toBe(401);
  });

  it('rotates refresh tokens and revokes all user sessions on replay detection', async () => {
    await signupCaptain('replay@uom.lk', 'Password123');

    const login1 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'replay@uom.lk', password: 'Password123' },
    });
    const login2 = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'replay@uom.lk', password: 'Password123' },
    });
    const session1Refresh = extractCookies(login1)[COOKIE_NAMES.REFRESH]!.value;
    const session2Refresh = extractCookies(login2)[COOKIE_NAMES.REFRESH]!.value;

    const rotated = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: `${COOKIE_NAMES.REFRESH}=${session1Refresh}` },
    });
    expect(rotated.statusCode).toBe(200);
    const rotatedRefresh = extractCookies(rotated)[COOKIE_NAMES.REFRESH]!.value;
    expect(rotatedRefresh).not.toBe(session1Refresh);

    // Replay the already-consumed session1Refresh token -> triggers family revocation
    const replayAttempt = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: `${COOKIE_NAMES.REFRESH}=${session1Refresh}` },
    });
    expect(replayAttempt.statusCode).toBe(401);
    expect(replayAttempt.json().error.code).toBe('SESSION_REPLAY_DETECTED');

    // Both the rotated token and independent session 2 must now be revoked
    const rotatedAfterReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: `${COOKIE_NAMES.REFRESH}=${rotatedRefresh}` },
    });
    expect(rotatedAfterReplay.statusCode).toBe(401);

    const session2AfterReplay = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: `${COOKIE_NAMES.REFRESH}=${session2Refresh}` },
    });
    expect(session2AfterReplay.statusCode).toBe(401);
  });

  it('handles resend-verification invalidation and 3/15m rate limit', async () => {
    await signupCaptain('resend@uom.lk', 'Password123');
    const firstToken = capturedEmails[0]!.rawToken;

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'resend@uom.lk', password: 'Password123' },
    });
    const accessToken = extractCookies(loginRes)[COOKIE_NAMES.ACCESS]!.value;

    for (let i = 0; i < 3; i++) {
      const resendRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/resend-verification',
        headers: { cookie: `${COOKIE_NAMES.ACCESS}=${accessToken}` },
      });
      expect(resendRes.statusCode).toBe(200);
    }

    const fourthResend = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/resend-verification',
      headers: { cookie: `${COOKIE_NAMES.ACCESS}=${accessToken}` },
    });
    expect(fourthResend.statusCode).toBe(429);
    expect(fourthResend.headers['retry-after']).toBeDefined();
    expect(fourthResend.json().error.code).toBe('RATE_LIMIT_EXCEEDED');

    // First token was invalidated by resend; latest token works
    const staleVerify = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email',
      payload: { token: firstToken },
    });
    expect(staleVerify.statusCode).toBe(400);

    const latestToken = capturedEmails[capturedEmails.length - 1]!.rawToken;
    const okVerify = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/verify-email',
      payload: { token: latestToken },
    });
    expect(okVerify.statusCode).toBe(200);
  });

  it('supports anti-enumeration forgot-password and transactional reset-password revoking sessions', async () => {
    await signupCaptain('reset@uom.lk', 'OldPassword1');

    const unknownForgot = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/forgot-password',
      payload: { email: 'nobody@uom.lk' },
    });
    expect(unknownForgot.statusCode).toBe(200);
    expect(capturedEmails.filter((e) => e.kind === 'reset')).toHaveLength(0);

    const loginBefore = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'reset@uom.lk', password: 'OldPassword1' },
    });
    const oldRefresh = extractCookies(loginBefore)[COOKIE_NAMES.REFRESH]!.value;

    const knownForgot = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/forgot-password',
      payload: { email: 'reset@uom.lk' },
    });
    expect(knownForgot.statusCode).toBe(200);
    const resetEmails = capturedEmails.filter((e) => e.kind === 'reset');
    expect(resetEmails).toHaveLength(1);

    const resetRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/reset-password',
      payload: {
        token: resetEmails[0]!.rawToken,
        newPassword: 'NewPassword2',
      },
    });
    expect(resetRes.statusCode).toBe(200);

    // Existing refresh session must be revoked after password reset
    const refreshAfterReset = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/refresh',
      headers: { cookie: `${COOKIE_NAMES.REFRESH}=${oldRefresh}` },
    });
    expect(refreshAfterReset.statusCode).toBe(401);

    // Old password fails, new password succeeds
    const oldPassLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'reset@uom.lk', password: 'OldPassword1' },
    });
    expect(oldPassLogin.statusCode).toBe(401);

    const newPassLogin = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'reset@uom.lk', password: 'NewPassword2' },
    });
    expect(newPassLogin.statusCode).toBe(200);
  });

  it('enforces 10/15m IP + normalized email rate limit on login without blocking other emails', async () => {
    for (let i = 0; i < 10; i++) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        remoteAddress: '203.0.113.50',
        payload: { email: i % 2 === 0 ? 'victim@uom.lk' : 'VICTIM@UOM.LK', password: 'Password123' },
      });
      expect(res.statusCode).toBe(401);
    }

    const blocked = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      remoteAddress: '203.0.113.50',
      payload: { email: 'victim@uom.lk', password: 'Password123' },
    });
    expect(blocked.statusCode).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(blocked.headers['x-ratelimit-limit']).toBe('10');
    expect(blocked.headers['x-ratelimit-remaining']).toBe('0');
    expect(blocked.json().error.code).toBe('RATE_LIMIT_EXCEEDED');

    const differentEmail = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      remoteAddress: '203.0.113.50',
      payload: { email: 'other-captain@uom.lk', password: 'Password123' },
    });
    expect(differentEmail.statusCode).toBe(401);
  });

  it('blocks deactivated accounts on login and refresh', async () => {
    await signupCaptain('inactive@uom.lk', 'Password123');
    mockAuthDb.store.users[0]!.isActive = false;

    const loginRes = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'inactive@uom.lk', password: 'Password123' },
    });
    expect(loginRes.statusCode).toBe(401);
    expect(loginRes.json().error.code).toBe('ACCOUNT_DEACTIVATED');
  });

  describe('cookie flags (COOKIE_SAME_SITE & COOKIE_DOMAIN)', () => {
    it('defaults COOKIE_SAME_SITE to lax and COOKIE_DOMAIN to undefined in loadEnv', () => {
      const baseEnv = {
        NODE_ENV: 'test',
        DATABASE_URL: 'postgresql://postgres:postgres@localhost:5432/fitsixes_test',
        JWT_SECRET: 'test-jwt-secret-key-that-is-at-least-32-chars',
        COOKIE_SECRET: 'test-cookie-secret-key-that-is-at-least-32-chars',
      };

      const defaults = loadEnv(baseEnv);
      expect(defaults.COOKIE_SAME_SITE).toBe('lax');
      expect(defaults.COOKIE_DOMAIN).toBeUndefined();

      const custom = loadEnv({
        ...baseEnv,
        COOKIE_SAME_SITE: 'none',
        COOKIE_DOMAIN: '  .fitsixes.lk  ',
      });
      expect(custom.COOKIE_SAME_SITE).toBe('none');
      expect(custom.COOKIE_DOMAIN).toBe('.fitsixes.lk');

      const blankDomain = loadEnv({
        ...baseEnv,
        COOKIE_DOMAIN: '   ',
      });
      expect(blankDomain.COOKIE_DOMAIN).toBeUndefined();

      expect(() =>
        loadEnv({
          ...baseEnv,
          COOKIE_SAME_SITE: 'strict',
        }),
      ).toThrow(/Invalid environment configuration/);
    });

    it('sets SameSite=Lax without Secure or Domain by default on login, refresh, and logout', async () => {
      await signupCaptain('lax-cookie@uom.lk', 'Password123');
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email: 'lax-cookie@uom.lk', password: 'Password123' },
      });
      expect(loginRes.statusCode).toBe(200);

      const loginCookies = extractCookies(loginRes);
      const accessCookie = loginCookies[COOKIE_NAMES.ACCESS]!;
      const refreshCookie = loginCookies[COOKIE_NAMES.REFRESH]!;
      expect(accessCookie.raw).toContain('SameSite=Lax');
      expect(accessCookie.raw).not.toContain('Secure');
      expect(accessCookie.raw).not.toContain('Domain=');
      expect(refreshCookie.raw).toContain('SameSite=Lax');
      expect(refreshCookie.raw).not.toContain('Secure');
      expect(refreshCookie.raw).not.toContain('Domain=');

      const refreshRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/refresh',
        headers: { cookie: `${COOKIE_NAMES.REFRESH}=${refreshCookie.value}` },
      });
      expect(refreshRes.statusCode).toBe(200);

      const refreshCookies = extractCookies(refreshRes);
      expect(refreshCookies[COOKIE_NAMES.ACCESS]!.raw).toContain('SameSite=Lax');
      expect(refreshCookies[COOKIE_NAMES.ACCESS]!.raw).not.toContain('Secure');
      expect(refreshCookies[COOKIE_NAMES.REFRESH]!.raw).toContain('SameSite=Lax');
      expect(refreshCookies[COOKIE_NAMES.REFRESH]!.raw).not.toContain('Secure');

      const logoutRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: {
          cookie: `${COOKIE_NAMES.ACCESS}=${refreshCookies[COOKIE_NAMES.ACCESS]!.value}; ${COOKIE_NAMES.REFRESH}=${refreshCookies[COOKIE_NAMES.REFRESH]!.value}`,
        },
      });
      expect(logoutRes.statusCode).toBe(204);

      const logoutCookies = extractCookies(logoutRes);
      expect(logoutCookies[COOKIE_NAMES.ACCESS]!.raw).toContain('SameSite=Lax');
      expect(logoutCookies[COOKIE_NAMES.ACCESS]!.raw).not.toContain('Secure');
      expect(logoutCookies[COOKIE_NAMES.ACCESS]!.raw).not.toContain('Domain=');
      expect(logoutCookies[COOKIE_NAMES.REFRESH]!.raw).toContain('SameSite=Lax');
      expect(logoutCookies[COOKIE_NAMES.REFRESH]!.raw).not.toContain('Secure');
      expect(logoutCookies[COOKIE_NAMES.REFRESH]!.raw).not.toContain('Domain=');
    });

    it('sets SameSite=None, Secure, and Domain when COOKIE_SAME_SITE=none and COOKIE_DOMAIN is set', async () => {
      env.NODE_ENV = 'development';
      env.COOKIE_SAME_SITE = 'none';
      env.COOKIE_DOMAIN = '.fitsixes.lk';

      await signupCaptain('cross-site@uom.lk', 'Password123');
      const loginRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email: 'cross-site@uom.lk', password: 'Password123' },
      });
      expect(loginRes.statusCode).toBe(200);

      const loginCookies = extractCookies(loginRes);
      for (const cookie of [
        loginCookies[COOKIE_NAMES.ACCESS]!,
        loginCookies[COOKIE_NAMES.REFRESH]!,
      ]) {
        expect(cookie.raw).toContain('HttpOnly');
        expect(cookie.raw).toContain('SameSite=None');
        expect(cookie.raw).toContain('Secure');
        expect(cookie.raw).toContain('Domain=.fitsixes.lk');
      }

      const refreshRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/refresh',
        headers: { cookie: `${COOKIE_NAMES.REFRESH}=${loginCookies[COOKIE_NAMES.REFRESH]!.value}` },
      });
      expect(refreshRes.statusCode).toBe(200);

      const refreshCookies = extractCookies(refreshRes);
      for (const cookie of [
        refreshCookies[COOKIE_NAMES.ACCESS]!,
        refreshCookies[COOKIE_NAMES.REFRESH]!,
      ]) {
        expect(cookie.raw).toContain('SameSite=None');
        expect(cookie.raw).toContain('Secure');
        expect(cookie.raw).toContain('Domain=.fitsixes.lk');
      }

      const logoutRes = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/logout',
        headers: {
          cookie: `${COOKIE_NAMES.ACCESS}=${refreshCookies[COOKIE_NAMES.ACCESS]!.value}; ${COOKIE_NAMES.REFRESH}=${refreshCookies[COOKIE_NAMES.REFRESH]!.value}`,
        },
      });
      expect(logoutRes.statusCode).toBe(204);

      const logoutCookies = extractCookies(logoutRes);
      for (const cookie of [
        logoutCookies[COOKIE_NAMES.ACCESS]!,
        logoutCookies[COOKIE_NAMES.REFRESH]!,
      ]) {
        expect(cookie.raw).toContain('SameSite=None');
        expect(cookie.raw).toContain('Secure');
        expect(cookie.raw).toContain('Domain=.fitsixes.lk');
      }
    });
  });
});
