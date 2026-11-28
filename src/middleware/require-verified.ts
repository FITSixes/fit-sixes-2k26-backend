import type { preHandlerAsyncHookHandler } from 'fastify';
import { AuthError, ForbiddenError } from '../lib/errors.js';

/**
 * PreHandler ensuring the authenticated user has verified their email address.
 */
export const requireVerifiedEmail: preHandlerAsyncHookHandler = async (request) => {
  if (!request.user) {
    throw new AuthError('Authentication required', 'UNAUTHORIZED');
  }

  if (!request.user.emailVerified) {
    throw new ForbiddenError(
      'Email verification is required before performing this action',
      'EMAIL_NOT_VERIFIED',
    );
  }
};
