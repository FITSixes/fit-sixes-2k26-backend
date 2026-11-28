import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';
import { USER_ROLES, type UserRole } from '../config/constants.js';
import { env } from '../config/env.js';
import { AuthError } from '../lib/errors.js';
import type { AuthenticatedUser } from '../types/fastify.d.ts';

export interface AccessTokenPayload {
  userId: string;
  role: UserRole;
  emailVerified: boolean;
}

export interface VerifiedAccessToken extends AuthenticatedUser {
  jti?: string;
}

export interface OpaqueTokenPair {
  rawToken: string;
  tokenHash: string;
}

function getJwtSecretKey(): Uint8Array {
  return new TextEncoder().encode(env.JWT_SECRET);
}

/**
 * Signs a short-lived HS256 JWT access token with sub, role, emailVerified (ev), and jti claims.
 */
export async function signAccessToken(payload: AccessTokenPayload): Promise<string> {
  return new SignJWT({
    role: payload.role,
    ev: payload.emailVerified,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(payload.userId)
    .setJti(randomUUID())
    .setIssuedAt()
    .setExpirationTime(env.JWT_ACCESS_EXPIRES_IN)
    .sign(getJwtSecretKey());
}

/**
 * Verifies an access token JWT and returns the authenticated user context.
 */
export async function verifyAccessToken(token: string): Promise<VerifiedAccessToken> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecretKey(), {
      algorithms: ['HS256'],
    });

    if (
      typeof payload.sub !== 'string' ||
      payload.sub.length === 0 ||
      typeof payload.role !== 'string' ||
      !USER_ROLES.includes(payload.role as UserRole) ||
      typeof payload.ev !== 'boolean'
    ) {
      throw new AuthError('Invalid access token claims', 'INVALID_TOKEN');
    }

    return {
      id: payload.sub,
      role: payload.role as UserRole,
      emailVerified: payload.ev,
      jti: typeof payload.jti === 'string' ? payload.jti : undefined,
    };
  } catch (error) {
    if (error instanceof AuthError) {
      throw error;
    }
    throw new AuthError('Invalid or expired access token', 'INVALID_TOKEN');
  }
}

/**
 * Generates a cryptographically random base64url-encoded opaque token.
 */
export function generateOpaqueToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/**
 * Computes a deterministic SHA-256 hex digest for storing opaque tokens safely in PostgreSQL.
 */
export function hashToken(rawToken: string): string {
  return createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Generates an opaque token along with its SHA-256 hash.
 */
export function generateTokenPair(bytes = 32): OpaqueTokenPair {
  const rawToken = generateOpaqueToken(bytes);
  return {
    rawToken,
    tokenHash: hashToken(rawToken),
  };
}
