import type { FastifyReply, FastifyRequest } from 'fastify';
import { COOKIE_NAMES, TOKEN_TTL_SECONDS } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { AuthError } from '../../lib/errors.js';
import { created, success } from '../../lib/response.js';
import type {
  ForgotPasswordBody,
  LoginBody,
  ResetPasswordBody,
  SignupBody,
  VerifyEmailBody,
} from './auth.schemas.js';
import * as authService from './auth.service.js';

const REFRESH_COOKIE_PATH = '/api/v1/auth/refresh';

function buildCookieOptions(path: string) {
  const sameSite = env.COOKIE_SAME_SITE;
  const secure = env.NODE_ENV === 'production' || sameSite === 'none';

  return {
    httpOnly: true,
    secure,
    sameSite,
    path,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };
}

function setAuthCookies(reply: FastifyReply, accessToken: string, refreshToken: string): void {
  reply.setCookie(COOKIE_NAMES.ACCESS, accessToken, {
    ...buildCookieOptions('/'),
    maxAge: TOKEN_TTL_SECONDS.ACCESS,
  });

  reply.setCookie(COOKIE_NAMES.REFRESH, refreshToken, {
    ...buildCookieOptions(REFRESH_COOKIE_PATH),
    maxAge: TOKEN_TTL_SECONDS.REFRESH,
  });
}

function clearAuthCookies(reply: FastifyReply): void {
  reply.clearCookie(COOKIE_NAMES.ACCESS, buildCookieOptions('/'));
  reply.clearCookie(COOKIE_NAMES.REFRESH, buildCookieOptions(REFRESH_COOKIE_PATH));
}

function getClientMeta(request: FastifyRequest): authService.SessionClientMeta {
  const rawAgent = request.headers['user-agent'];
  return {
    userAgent: typeof rawAgent === 'string' ? rawAgent : null,
    ipAddress: request.ip,
  };
}

export async function signupHandler(
  request: FastifyRequest<{ Body: SignupBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const user = await authService.signup(request.body);
  return created(reply, { user });
}

export async function loginHandler(
  request: FastifyRequest<{ Body: LoginBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const result = await authService.login(request.body, getClientMeta(request));
  setAuthCookies(reply, result.accessToken, result.refreshToken);
  return success(reply, { user: result.user });
}

export async function refreshHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const rawRefreshToken = request.cookies?.[COOKIE_NAMES.REFRESH];

  try {
    const result = await authService.refresh(rawRefreshToken, getClientMeta(request));
    setAuthCookies(reply, result.accessToken, result.refreshToken);
    return success(reply, { user: result.user });
  } catch (error) {
    clearAuthCookies(reply);
    throw error;
  }
}

export async function logoutHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const rawRefreshToken = request.cookies?.[COOKIE_NAMES.REFRESH];
  await authService.logout(rawRefreshToken);
  clearAuthCookies(reply);
  return reply.code(204).send();
}

export async function verifyEmailHandler(
  request: FastifyRequest<{ Body: VerifyEmailBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const result = await authService.verifyEmail(request.body.token);
  return success(reply, result);
}

export async function resendVerificationHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  if (!request.user) {
    throw new AuthError('Authentication required', 'UNAUTHORIZED');
  }
  const result = await authService.resendVerification(request.user.id);
  return success(reply, result);
}

export async function forgotPasswordHandler(
  request: FastifyRequest<{ Body: ForgotPasswordBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const result = await authService.forgotPassword(request.body.email);
  return success(reply, result);
}

export async function resetPasswordHandler(
  request: FastifyRequest<{ Body: ResetPasswordBody }>,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const result = await authService.resetPassword(request.body.token, request.body.newPassword);
  clearAuthCookies(reply);
  return success(reply, result);
}

export async function getMeHandler(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  if (!request.user) {
    throw new AuthError('Authentication required', 'UNAUTHORIZED');
  }
  const result = await authService.getMe(request.user.id);
  return success(reply, result);
}
