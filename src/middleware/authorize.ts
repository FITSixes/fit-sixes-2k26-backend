import type { preHandlerAsyncHookHandler } from 'fastify';
import type { UserRole } from '../config/constants.js';
import { AuthError, ForbiddenError } from '../lib/errors.js';

/**
 * Role-based access control preHandler restricting route access to explicit allowed roles.
 */
export function requireRole(...allowedRoles: UserRole[]): preHandlerAsyncHookHandler {
  return async (request) => {
    if (!request.user) {
      throw new AuthError('Authentication required', 'UNAUTHORIZED');
    }

    if (!allowedRoles.includes(request.user.role)) {
      throw new ForbiddenError('Insufficient permissions', 'FORBIDDEN');
    }
  };
}

export const authorize = requireRole;
