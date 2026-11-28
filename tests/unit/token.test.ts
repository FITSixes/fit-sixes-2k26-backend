import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { env } from '../../src/config/env.js';
import { AuthError } from '../../src/lib/errors.js';
import {
  generateOpaqueToken,
  generateTokenPair,
  hashToken,
  signAccessToken,
  verifyAccessToken,
} from '../../src/services/token.service.js';

describe('token.service', () => {
  it('signs and verifies HS256 JWT access tokens with expected user claims', async () => {
    const jwt = await signAccessToken({
      userId: '11111111-1111-4111-8111-111111111111',
      role: 'CAPTAIN',
      emailVerified: true,
    });

    const verified = await verifyAccessToken(jwt);

    expect(verified.id).toBe('11111111-1111-4111-8111-111111111111');
    expect(verified.role).toBe('CAPTAIN');
    expect(verified.emailVerified).toBe(true);
    expect(typeof verified.jti).toBe('string');
  });

  it('rejects malformed, tampered, or expired JWT tokens with AuthError', async () => {
    const jwt = await signAccessToken({
      userId: '11111111-1111-4111-8111-111111111111',
      role: 'ADMIN',
      emailVerified: false,
    });

    const parts = jwt.split('.');
    const tampered = `${parts[0]}.${parts[1]}.invalid-signature`;

    await expect(verifyAccessToken(tampered)).rejects.toBeInstanceOf(AuthError);
    await expect(verifyAccessToken('not-a-jwt')).rejects.toBeInstanceOf(AuthError);

    const expiredJwt = await new SignJWT({ role: 'CAPTAIN', ev: true })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('11111111-1111-4111-8111-111111111111')
      .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(new TextEncoder().encode(env.JWT_SECRET));

    await expect(verifyAccessToken(expiredJwt)).rejects.toBeInstanceOf(AuthError);
  });

  it('rejects JWT tokens with invalid role or missing claims', async () => {
    const badClaimsJwt = await new SignJWT({ role: 'SUPERUSER', ev: true })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('11111111-1111-4111-8111-111111111111')
      .setIssuedAt()
      .setExpirationTime('15m')
      .sign(new TextEncoder().encode(env.JWT_SECRET));

    await expect(verifyAccessToken(badClaimsJwt)).rejects.toBeInstanceOf(AuthError);
  });

  it('generates 32-byte base64url opaque tokens and deterministic SHA-256 hashes', () => {
    const raw1 = generateOpaqueToken();
    const raw2 = generateOpaqueToken();

    expect(raw1).not.toBe(raw2);
    expect(raw1).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const hash1 = hashToken(raw1);
    const hash1Repeat = hashToken(raw1);
    expect(hash1).toBe(hash1Repeat);
    expect(hash1).toMatch(/^[a-f0-9]{64}$/);
    expect(hash1).not.toBe(raw1);

    const pair = generateTokenPair();
    expect(pair.tokenHash).toBe(hashToken(pair.rawToken));
  });
});
