import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { TOKEN_TTL_MS } from '../../config/constants.js';
import { db, withTransaction } from '../../db/index.js';
import { emailTokens, users, type User } from '../../db/schema/index.js';
import { AppError, AuthError, ConflictError } from '../../lib/errors.js';
import { sendPasswordResetEmail, sendVerificationEmail } from '../../services/email.service.js';
import { hashPassword, verifyPassword } from '../../services/password.service.js';
import {
  createSession,
  revokeAllUserSessions,
  revokeSessionByTokenHash,
  rotateSession,
} from '../../services/session.service.js';
import { generateTokenPair, hashToken, signAccessToken } from '../../services/token.service.js';
import type { LoginBody, SignupBody } from './auth.schemas.js';

export interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  organizationType: User['organizationType'];
  organizationName: string;
  isPartner: boolean;
  role: User['role'];
  emailVerifiedAt: Date | null;
  lastLoginAt: Date | null;
  createdAt: Date;
}

export interface SessionClientMeta {
  userAgent?: string | null;
  ipAddress?: string | null;
}

export interface AuthSessionResult {
  user: PublicUser;
  accessToken: string;
  refreshToken: string;
}

function toPublicUser(user: User): PublicUser {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    organizationType: user.organizationType,
    organizationName: user.organizationName,
    isPartner: user.isPartner,
    role: user.role,
    emailVerifiedAt: user.emailVerifiedAt,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: string }).code === '23505'
  );
}

/**
 * Registers a new CAPTAIN account, creates a 24h email verification token, and sends verification email.
 */
export async function signup(input: SignupBody): Promise<PublicUser> {
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(sql`lower(${users.email})`, input.email))
    .limit(1);

  if (existing[0]) {
    throw new ConflictError(
      'An account with this email already exists',
      [{ field: 'email', issue: 'ALREADY_EXISTS', message: 'Email is already registered' }],
      'EMAIL_ALREADY_EXISTS',
    );
  }

  const passwordHash = await hashPassword(input.password);

  let createdUser: User | undefined;
  try {
    [createdUser] = await db
      .insert(users)
      .values({
        email: input.email,
        passwordHash,
        fullName: input.fullName,
        phone: input.phone,
        organizationType: input.organizationType,
        organizationName: input.organizationName,
        role: 'CAPTAIN',
        emailVerifiedAt: null,
        isActive: true,
      })
      .returning();
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new ConflictError(
        'An account with this email already exists',
        [{ field: 'email', issue: 'ALREADY_EXISTS', message: 'Email is already registered' }],
        'EMAIL_ALREADY_EXISTS',
      );
    }
    throw error;
  }

  if (!createdUser) {
    throw new Error('Failed to create user account');
  }

  const { rawToken, tokenHash } = generateTokenPair();
  await db.insert(emailTokens).values({
    userId: createdUser.id,
    purpose: 'EMAIL_VERIFY',
    tokenHash,
    expiresAt: new Date(Date.now() + TOKEN_TTL_MS.EMAIL_VERIFY),
  });

  await sendVerificationEmail({
    to: createdUser.email,
    fullName: createdUser.fullName,
    rawToken,
  });

  return toPublicUser(createdUser);
}

/**
 * Authenticates credentials, records a hashed refresh session, and returns access + refresh tokens.
 */
export async function login(
  input: LoginBody,
  meta: SessionClientMeta,
): Promise<AuthSessionResult> {
  const [user] = await db
    .select()
    .from(users)
    .where(eq(sql`lower(${users.email})`, input.email))
    .limit(1);

  if (!user) {
    throw new AuthError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  if (!user.isActive) {
    throw new AuthError('Account has been deactivated', 'ACCOUNT_DEACTIVATED');
  }

  const isValid = await verifyPassword(user.passwordHash, input.password);
  if (!isValid) {
    throw new AuthError('Invalid email or password', 'INVALID_CREDENTIALS');
  }

  const accessToken = await signAccessToken({
    userId: user.id,
    role: user.role,
    emailVerified: user.emailVerifiedAt !== null,
  });

  const { rawToken, tokenHash } = generateTokenPair();
  const now = new Date();

  await createSession({
    userId: user.id,
    refreshTokenHash: tokenHash,
    expiresAt: new Date(now.getTime() + TOKEN_TTL_MS.REFRESH),
    userAgent: meta.userAgent,
    ipAddress: meta.ipAddress,
  });

  await db
    .update(users)
    .set({ lastLoginAt: now, updatedAt: now })
    .where(eq(users.id, user.id));

  return {
    user: toPublicUser({ ...user, lastLoginAt: now }),
    accessToken,
    refreshToken: rawToken,
  };
}

/**
 * Rotates a refresh token atomically and revokes all user sessions if a revoked token is replayed.
 */
export async function refresh(
  rawRefreshToken: string | undefined,
  meta: SessionClientMeta,
): Promise<AuthSessionResult> {
  if (!rawRefreshToken) {
    throw new AuthError('Session expired or missing', 'SESSION_EXPIRED');
  }

  const currentRefreshTokenHash = hashToken(rawRefreshToken);
  const newPair = generateTokenPair();
  const newExpiresAt = new Date(Date.now() + TOKEN_TTL_MS.REFRESH);

  const rotation = await rotateSession({
    currentRefreshTokenHash,
    newRefreshTokenHash: newPair.tokenHash,
    newExpiresAt,
    userAgent: meta.userAgent,
    ipAddress: meta.ipAddress,
  });

  if (rotation.status === 'not_found' || rotation.status === 'expired') {
    throw new AuthError('Session expired or invalid. Please log in again.', 'SESSION_EXPIRED');
  }

  if (rotation.status === 'replay_detected') {
    throw new AuthError(
      'Refresh token reuse detected. All active sessions have been revoked.',
      'SESSION_REPLAY_DETECTED',
    );
  }

  const [user] = await db
    .select()
    .from(users)
    .where(eq(users.id, rotation.userId))
    .limit(1);

  if (!user || !user.isActive) {
    await revokeAllUserSessions(rotation.userId);
    throw new AuthError('Account is unavailable or deactivated', 'ACCOUNT_DEACTIVATED');
  }

  const accessToken = await signAccessToken({
    userId: user.id,
    role: user.role,
    emailVerified: user.emailVerifiedAt !== null,
  });

  return {
    user: toPublicUser(user),
    accessToken,
    refreshToken: newPair.rawToken,
  };
}

/**
 * Revokes the presented refresh session on logout if a refresh token cookie was supplied.
 */
export async function logout(rawRefreshToken: string | undefined): Promise<void> {
  if (!rawRefreshToken) {
    return;
  }

  await revokeSessionByTokenHash(hashToken(rawRefreshToken));
}

/**
 * Consumes a single-use EMAIL_VERIFY token and marks the user's email as verified.
 */
export async function verifyEmail(rawToken: string): Promise<{ message: string }> {
  const tokenHash = hashToken(rawToken);
  const now = new Date();

  const verified = await withTransaction(async (tx) => {
    const [tokenRow] = await tx
      .select()
      .from(emailTokens)
      .where(
        and(
          eq(emailTokens.tokenHash, tokenHash),
          eq(emailTokens.purpose, 'EMAIL_VERIFY'),
          isNull(emailTokens.consumedAt),
          gt(emailTokens.expiresAt, now),
        ),
      )
      .limit(1);

    if (!tokenRow) {
      return false;
    }

    const consumed = await tx
      .update(emailTokens)
      .set({ consumedAt: now })
      .where(and(eq(emailTokens.id, tokenRow.id), isNull(emailTokens.consumedAt)))
      .returning({ id: emailTokens.id });

    if (consumed.length === 0) {
      return false;
    }

    await tx
      .update(users)
      .set({ emailVerifiedAt: now, updatedAt: now })
      .where(and(eq(users.id, tokenRow.userId), isNull(users.emailVerifiedAt)));

    return true;
  });

  if (!verified) {
    throw new AppError(
      'Verification token is invalid or has expired',
      400,
      'INVALID_OR_EXPIRED_TOKEN',
    );
  }

  return { message: 'Email verified successfully' };
}

/**
 * Invalidates prior verification tokens and sends a fresh 24-hour verification link.
 */
export async function resendVerification(userId: string): Promise<{ message: string }> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);

  if (!user) {
    throw new AuthError('Authentication required', 'UNAUTHORIZED');
  }

  if (!user.isActive) {
    throw new AuthError('Account has been deactivated', 'ACCOUNT_DEACTIVATED');
  }

  if (user.emailVerifiedAt !== null) {
    throw new AppError('Email address is already verified', 400, 'ALREADY_VERIFIED');
  }

  const now = new Date();
  await db
    .update(emailTokens)
    .set({ consumedAt: now })
    .where(
      and(
        eq(emailTokens.userId, user.id),
        eq(emailTokens.purpose, 'EMAIL_VERIFY'),
        isNull(emailTokens.consumedAt),
      ),
    );

  const { rawToken, tokenHash } = generateTokenPair();
  await db.insert(emailTokens).values({
    userId: user.id,
    purpose: 'EMAIL_VERIFY',
    tokenHash,
    expiresAt: new Date(now.getTime() + TOKEN_TTL_MS.EMAIL_VERIFY),
  });

  await sendVerificationEmail({
    to: user.email,
    fullName: user.fullName,
    rawToken,
  });

  return { message: 'Verification email sent' };
}

/**
 * Issues a 1-hour PASSWORD_RESET token if an active user exists, without leaking account existence.
 */
export async function forgotPassword(email: string): Promise<{ message: string }> {
  const [user] = await db
    .select()
    .from(users)
    .where(eq(sql`lower(${users.email})`, email))
    .limit(1);

  if (user && user.isActive) {
    const now = new Date();
    await db
      .update(emailTokens)
      .set({ consumedAt: now })
      .where(
        and(
          eq(emailTokens.userId, user.id),
          eq(emailTokens.purpose, 'PASSWORD_RESET'),
          isNull(emailTokens.consumedAt),
        ),
      );

    const { rawToken, tokenHash } = generateTokenPair();
    await db.insert(emailTokens).values({
      userId: user.id,
      purpose: 'PASSWORD_RESET',
      tokenHash,
      expiresAt: new Date(now.getTime() + TOKEN_TTL_MS.PASSWORD_RESET),
    });

    await sendPasswordResetEmail({
      to: user.email,
      fullName: user.fullName,
      rawToken,
    });
  }

  return {
    message: 'If an account with that email exists, a password reset link has been sent',
  };
}

/**
 * Consumes a PASSWORD_RESET token, updates the password hash, and revokes all user sessions in a transaction.
 */
export async function resetPassword(
  rawToken: string,
  newPassword: string,
): Promise<{ message: string }> {
  const tokenHash = hashToken(rawToken);
  const newPasswordHash = await hashPassword(newPassword);
  const now = new Date();

  const updated = await withTransaction(async (tx) => {
    const [tokenRow] = await tx
      .select()
      .from(emailTokens)
      .where(
        and(
          eq(emailTokens.tokenHash, tokenHash),
          eq(emailTokens.purpose, 'PASSWORD_RESET'),
          isNull(emailTokens.consumedAt),
          gt(emailTokens.expiresAt, now),
        ),
      )
      .limit(1);

    if (!tokenRow) {
      return false;
    }

    const consumed = await tx
      .update(emailTokens)
      .set({ consumedAt: now })
      .where(and(eq(emailTokens.id, tokenRow.id), isNull(emailTokens.consumedAt)))
      .returning({ id: emailTokens.id });

    if (consumed.length === 0) {
      return false;
    }

    await tx
      .update(users)
      .set({ passwordHash: newPasswordHash, updatedAt: now })
      .where(eq(users.id, tokenRow.userId));

    await revokeAllUserSessions(tokenRow.userId, tx);

    return true;
  });

  if (!updated) {
    throw new AppError(
      'Password reset token is invalid or has expired',
      400,
      'INVALID_OR_EXPIRED_TOKEN',
    );
  }

  return { message: 'Password has been reset successfully. Please log in.' };
}

/**
 * Fetches the authenticated user's profile without sensitive fields.
 */
export async function getMe(userId: string): Promise<{ user: PublicUser }> {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);

  if (!user || !user.isActive) {
    throw new AuthError('Authentication required', 'UNAUTHORIZED');
  }

  return { user: toPublicUser(user) };
}
