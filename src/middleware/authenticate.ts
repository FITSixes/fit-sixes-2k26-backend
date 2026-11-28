import type { FastifyRequest, preHandlerAsyncHookHandler } from 'fastify';
import { COOKIE_NAMES } from '../config/constants.js';
import { AuthError } from '../lib/errors.js';
import { verifyAccessToken } from '../services/token.service.js';

export type AuthenticateMode = 'required' | 'optional';

/**
 * Extracts a JWT access token from the `fs_access` cookie or `Authorization: Bearer` header.
 */
export function extractAccessToken(request: FastifyRequest): string | null {
  const cookieToken = request.cookies?.[COOKIE_NAMES.ACCESS];
  if (typeof cookieToken === 'string' && cookieToken.trim().length > 0) {
    return cookieToken.trim();
  }

  const authHeader = request.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.toLowerCase().startsWith('bearer ')) {
    const token = authHeader.slice(7).trim();
    return token.length > 0 ? token : null;
  }

  return null;
}

/**
 * Creates an authentication preHandler in `required` or `optional` mode.
 */
export function createAuthenticate(mode: AuthenticateMode = 'required'): preHandlerAsyncHookHandler {
  return async (request) => {
    const token = extractAccessToken(request);

    if (!token) {
      if (mode === 'required') {
        throw new AuthError('Authentication required', 'UNAUTHORIZED');
      }
      return;
    }

    try {
      const verified = await verifyAccessToken(token);
      request.user = {
        id: verified.id,
        role: verified.role,
        emailVerified: verified.emailVerified,
      };
    } catch (error) {
      if (mode === 'required') {
        throw error;
      }
      request.user = undefined;
    }
  };
}

/**
 * Required authentication preHandler. Rejects missing or invalid tokens with 401.
 */
export const authenticate = createAuthenticate('required');

/**
 * Optional authentication preHandler. Populates `request.user` when a valid token is present.
 */
export const authenticateOptional = createAuthenticate('optional');
