import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { RATE_LIMIT_PRESETS } from '../../config/constants.js';
import { authenticate } from '../../middleware/authenticate.js';
import {
  forgotPasswordHandler,
  getMeHandler,
  loginHandler,
  logoutHandler,
  refreshHandler,
  resendVerificationHandler,
  resetPasswordHandler,
  signupHandler,
  verifyEmailHandler,
} from './auth.controller.js';
import {
  forgotPasswordBodySchema,
  loginBodySchema,
  resetPasswordBodySchema,
  signupBodySchema,
  verifyEmailBodySchema,
} from './auth.schemas.js';

function ipPlusEmailKeyGenerator(request: FastifyRequest): string {
  const rawEmail = (request.body as { email?: unknown } | undefined)?.email;
  const normalizedEmail =
    typeof rawEmail === 'string' && rawEmail.trim().length > 0
      ? rawEmail.trim().toLowerCase()
      : 'anonymous';

  return `${request.ip}:${normalizedEmail}`;
}

export const authRoutes: FastifyPluginAsync = async (app) => {
  const typedApp = app.withTypeProvider<ZodTypeProvider>();

  typedApp.post('/signup', {
    schema: {
      body: signupBodySchema,
    },
    config: {
      rateLimit: {
        ...RATE_LIMIT_PRESETS.AUTH_STRICT,
        hook: 'preHandler',
        keyGenerator: ipPlusEmailKeyGenerator,
      },
    },
    handler: signupHandler,
  });

  typedApp.post('/login', {
    schema: {
      body: loginBodySchema,
    },
    config: {
      rateLimit: {
        ...RATE_LIMIT_PRESETS.AUTH_STRICT,
        hook: 'preHandler',
        keyGenerator: ipPlusEmailKeyGenerator,
      },
    },
    handler: loginHandler,
  });

  typedApp.post('/refresh', {
    config: {
      rateLimit: {
        ...RATE_LIMIT_PRESETS.PUBLIC_READ,
      },
    },
    handler: refreshHandler,
  });

  typedApp.post('/logout', {
    preHandler: [authenticate],
    handler: logoutHandler,
  });

  typedApp.post('/verify-email', {
    schema: {
      body: verifyEmailBodySchema,
    },
    handler: verifyEmailHandler,
  });

  typedApp.post('/resend-verification', {
    preHandler: [authenticate],
    config: {
      rateLimit: {
        ...RATE_LIMIT_PRESETS.RESEND_VERIFICATION,
        hook: 'preHandler',
        keyGenerator: (request: FastifyRequest) => request.user?.id ?? request.ip,
      },
    },
    handler: resendVerificationHandler,
  });

  typedApp.post('/forgot-password', {
    schema: {
      body: forgotPasswordBodySchema,
    },
    config: {
      rateLimit: {
        ...RATE_LIMIT_PRESETS.AUTH_STRICT,
        hook: 'preHandler',
        keyGenerator: ipPlusEmailKeyGenerator,
      },
    },
    handler: forgotPasswordHandler,
  });

  typedApp.post('/reset-password', {
    schema: {
      body: resetPasswordBodySchema,
    },
    handler: resetPasswordHandler,
  });

  typedApp.get('/me', {
    preHandler: [authenticate],
    handler: getMeHandler,
  });
};
