import { isIP } from 'node:net';
import { and, eq, isNull } from 'drizzle-orm';
import { db, withTransaction, type Database, type TransactionDatabase } from '../db/index.js';
import { sessions, type Session } from '../db/schema/index.js';

export type DbExecutor = Database | TransactionDatabase;

export interface CreateSessionInput {
  userId: string;
  refreshTokenHash: string;
  expiresAt: Date;
  userAgent?: string | null;
  ipAddress?: string | null;
}

export interface RotateSessionInput {
  currentRefreshTokenHash: string;
  newRefreshTokenHash: string;
  newExpiresAt: Date;
  userAgent?: string | null;
  ipAddress?: string | null;
}

export type RotateSessionResult =
  | {
      status: 'rotated';
      previousSessionId: string;
      newSession: Session;
      userId: string;
    }
  | {
      status: 'replay_detected';
      userId: string;
    }
  | {
      status: 'expired';
      userId: string;
    }
  | {
      status: 'not_found';
    };

function normalizeIpAddress(ip?: string | null): string | null {
  if (!ip) {
    return null;
  }
  const trimmed = ip.trim().replace(/^::ffff:/, '');
  return isIP(trimmed) !== 0 ? trimmed : null;
}

function asDatabase(executor: DbExecutor): Database {
  return executor as Database;
}

/**
 * Inserts a new refresh session row.
 */
export async function createSession(
  input: CreateSessionInput,
  executor: DbExecutor = db,
): Promise<Session> {
  const [created] = await asDatabase(executor)
    .insert(sessions)
    .values({
      userId: input.userId,
      refreshTokenHash: input.refreshTokenHash,
      expiresAt: input.expiresAt,
      userAgent: input.userAgent ?? null,
      ipAddress: normalizeIpAddress(input.ipAddress),
    })
    .returning();

  if (!created) {
    throw new Error('Failed to create session record');
  }

  return created;
}

/**
 * Finds a session record by its SHA-256 refresh token hash.
 */
export async function findSessionByTokenHash(
  refreshTokenHash: string,
  executor: DbExecutor = db,
): Promise<Session | null> {
  const [session] = await asDatabase(executor)
    .select()
    .from(sessions)
    .where(eq(sessions.refreshTokenHash, refreshTokenHash))
    .limit(1);

  return session ?? null;
}

/**
 * Revokes a single session by ID if it has not already been revoked.
 */
export async function revokeSessionById(
  sessionId: string,
  executor: DbExecutor = db,
): Promise<void> {
  await asDatabase(executor)
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)));
}

/**
 * Revokes a single session by refresh token hash if active.
 */
export async function revokeSessionByTokenHash(
  refreshTokenHash: string,
  executor: DbExecutor = db,
): Promise<void> {
  await asDatabase(executor)
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.refreshTokenHash, refreshTokenHash), isNull(sessions.revokedAt)));
}

/**
 * Revokes all active sessions belonging to a user.
 */
export async function revokeAllUserSessions(
  userId: string,
  executor: DbExecutor = db,
): Promise<number> {
  const revoked = await asDatabase(executor)
    .update(sessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id });

  return revoked.length;
}

/**
 * Atomically rotates a refresh session inside a DB transaction.
 * If an already-revoked token is replayed, revokes all active sessions for that user.
 */
export async function rotateSession(input: RotateSessionInput): Promise<RotateSessionResult> {
  return withTransaction(async (tx) => {
    const existing = await findSessionByTokenHash(input.currentRefreshTokenHash, tx);
    if (!existing) {
      return { status: 'not_found' };
    }

    if (existing.revokedAt !== null) {
      await revokeAllUserSessions(existing.userId, tx);
      return { status: 'replay_detected', userId: existing.userId };
    }

    const now = new Date();
    if (existing.expiresAt <= now) {
      await revokeSessionById(existing.id, tx);
      return { status: 'expired', userId: existing.userId };
    }

    // Guard against concurrent refresh races by requiring revokedAt IS NULL in the UPDATE.
    const revokedRows = await tx
      .update(sessions)
      .set({ revokedAt: now })
      .where(and(eq(sessions.id, existing.id), isNull(sessions.revokedAt)))
      .returning({ id: sessions.id });

    if (revokedRows.length === 0) {
      await revokeAllUserSessions(existing.userId, tx);
      return { status: 'replay_detected', userId: existing.userId };
    }

    const newSession = await createSession(
      {
        userId: existing.userId,
        refreshTokenHash: input.newRefreshTokenHash,
        expiresAt: input.newExpiresAt,
        userAgent: input.userAgent,
        ipAddress: input.ipAddress,
      },
      tx,
    );

    return {
      status: 'rotated',
      previousSessionId: existing.id,
      newSession,
      userId: existing.userId,
    };
  });
}
