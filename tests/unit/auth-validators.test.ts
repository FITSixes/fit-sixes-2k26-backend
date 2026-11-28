import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import { describe, expect, it } from 'vitest';
import { COOKIE_NAMES } from '../../src/config/constants.js';
import { authenticate, authenticateOptional } from '../../src/middleware/authenticate.js';
import { requireRole } from '../../src/middleware/authorize.js';
import { requireVerifiedEmail } from '../../src/middleware/require-verified.js';
import {
  forgotPasswordBodySchema,
  loginBodySchema,
  resetPasswordBodySchema,
  signupBodySchema,
  verifyEmailBodySchema,
} from '../../src/modules/auth/auth.schemas.js';
import { registerErrorHandlerPlugin } from '../../src/plugins/error-handler.plugin.js';
import { signAccessToken } from '../../src/services/token.service.js';

describe('auth.schemas', () => {
  it('validates and normalizes signup payload', () => {
    const parsed = signupBodySchema.parse({
      fullName: '  Kavindu Perera  ',
      email: '  Kavindu.Captain@UOM.LK  ',
      phone: '+94 77 123 4567',
      organizationType: 'UNIVERSITY',
      organizationName: 'University of Moratuwa',
      password: 'Password123',
    });

    expect(parsed.fullName).toBe('Kavindu Perera');
    expect(parsed.email).toBe('kavindu.captain@uom.lk');
    expect(parsed.organizationType).toBe('UNIVERSITY');
  });

  it('rejects weak passwords, invalid emails, and invalid phone numbers on signup', () => {
    expect(
      signupBodySchema.safeParse({
        fullName: 'Test User',
        email: 'not-an-email',
        phone: '+94771234567',
        organizationType: 'INDUSTRY',
        organizationName: 'Acme Corp',
        password: 'Password123',
      }).success,
    ).toBe(false);

    for (const badPassword of ['short1A', 'alllowercase1', 'ALLUPPERCASE1', 'NoDigitsHere']) {
      expect(
        signupBodySchema.safeParse({
          fullName: 'Test User',
          email: 'user@example.com',
          phone: '+94771234567',
          organizationType: 'INTERNAL',
          organizationName: 'FIT',
          password: badPassword,
        }).success,
      ).toBe(false);
    }

    expect(
      signupBodySchema.safeParse({
        fullName: 'Test User',
        email: 'user@example.com',
        phone: 'abc',
        organizationType: 'UNIVERSITY',
        organizationName: 'UOM',
        password: 'Password123',
      }).success,
    ).toBe(false);
  });

  it('validates login, verify-email, forgot-password, and reset-password schemas', () => {
    expect(
      loginBodySchema.parse({ email: '  USER@Example.com ', password: 'x' }),
    ).toEqual({ email: 'user@example.com', password: 'x' });

    expect(verifyEmailBodySchema.parse({ token: '  tok_123  ' })).toEqual({ token: 'tok_123' });
    expect(verifyEmailBodySchema.safeParse({ token: '   ' }).success).toBe(false);

    expect(forgotPasswordBodySchema.parse({ email: 'ADMIN@fitsixes.lk' })).toEqual({
      email: 'admin@fitsixes.lk',
    });

    expect(
      resetPasswordBodySchema.safeParse({ token: 'abc', newPassword: 'weak' }).success,
    ).toBe(false);
    expect(
      resetPasswordBodySchema.safeParse({ token: 'abc', newPassword: 'StrongPass1' }).success,
    ).toBe(true);
  });
});

describe('auth and RBAC middleware', () => {
  async function createMiddlewareTestApp() {
    const app = Fastify({ logger: false });
    app.addHook('onRequest', async (req) => {
      req.requestId = 'req_test';
    });
    await app.register(cookie);
    registerErrorHandlerPlugin(app);

    app.get('/protected', { preHandler: [authenticate] }, async (req) => ({ user: req.user }));
    app.get('/optional', { preHandler: [authenticateOptional] }, async (req) => ({
      user: req.user ?? null,
    }));
    app.get(
      '/admin-only',
      { preHandler: [authenticate, requireRole('ADMIN')] },
      async (req) => ({ user: req.user }),
    );
    app.get(
      '/verified-captain',
      { preHandler: [authenticate, requireVerifiedEmail, requireRole('CAPTAIN', 'ADMIN')] },
      async (req) => ({ user: req.user }),
    );

    await app.ready();
    return app;
  }

  it('extracts JWT from fs_access cookie or Authorization Bearer header and rejects missing/invalid tokens', async () => {
    const app = await createMiddlewareTestApp();
    try {
      const token = await signAccessToken({
        userId: 'user-1',
        role: 'CAPTAIN',
        emailVerified: true,
      });

      const unauth = await app.inject({ method: 'GET', url: '/protected' });
      expect(unauth.statusCode).toBe(401);
      expect(unauth.json().error.code).toBe('UNAUTHORIZED');

      const invalid = await app.inject({
        method: 'GET',
        url: '/protected',
        headers: { authorization: 'Bearer invalid.jwt.value' },
      });
      expect(invalid.statusCode).toBe(401);
      expect(invalid.json().error.code).toBe('INVALID_TOKEN');

      const byCookie = await app.inject({
        method: 'GET',
        url: '/protected',
        headers: { cookie: `${COOKIE_NAMES.ACCESS}=${token}` },
      });
      expect(byCookie.statusCode).toBe(200);
      expect(byCookie.json().user).toEqual({
        id: 'user-1',
        role: 'CAPTAIN',
        emailVerified: true,
      });

      const byBearer = await app.inject({
        method: 'GET',
        url: '/protected',
        headers: { authorization: `Bearer ${token}` },
      });
      expect(byBearer.statusCode).toBe(200);
      expect(byBearer.json().user.id).toBe('user-1');

      const optAnon = await app.inject({ method: 'GET', url: '/optional' });
      expect(optAnon.statusCode).toBe(200);
      expect(optAnon.json().user).toBeNull();

      const optBadToken = await app.inject({
        method: 'GET',
        url: '/optional',
        headers: { authorization: 'Bearer bad' },
      });
      expect(optBadToken.statusCode).toBe(200);
      expect(optBadToken.json().user).toBeNull();
    } finally {
      await app.close();
    }
  });

  it('enforces requireRole and requireVerifiedEmail', async () => {
    const app = await createMiddlewareTestApp();
    try {
      const unverifiedCaptain = await signAccessToken({
        userId: 'cap-1',
        role: 'CAPTAIN',
        emailVerified: false,
      });
      const verifiedCaptain = await signAccessToken({
        userId: 'cap-2',
        role: 'CAPTAIN',
        emailVerified: true,
      });
      const adminToken = await signAccessToken({
        userId: 'adm-1',
        role: 'ADMIN',
        emailVerified: true,
      });

      const captainToAdmin = await app.inject({
        method: 'GET',
        url: '/admin-only',
        headers: { authorization: `Bearer ${verifiedCaptain}` },
      });
      expect(captainToAdmin.statusCode).toBe(403);
      expect(captainToAdmin.json().error.code).toBe('FORBIDDEN');

      const adminToAdmin = await app.inject({
        method: 'GET',
        url: '/admin-only',
        headers: { authorization: `Bearer ${adminToken}` },
      });
      expect(adminToAdmin.statusCode).toBe(200);

      const unverifiedRes = await app.inject({
        method: 'GET',
        url: '/verified-captain',
        headers: { authorization: `Bearer ${unverifiedCaptain}` },
      });
      expect(unverifiedRes.statusCode).toBe(403);
      expect(unverifiedRes.json().error.code).toBe('EMAIL_NOT_VERIFIED');

      const verifiedRes = await app.inject({
        method: 'GET',
        url: '/verified-captain',
        headers: { authorization: `Bearer ${verifiedCaptain}` },
      });
      expect(verifiedRes.statusCode).toBe(200);
    } finally {
      await app.close();
    }
  });
});
