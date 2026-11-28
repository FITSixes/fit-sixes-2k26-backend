import { isIP } from 'node:net';
import type { FastifyRequest } from 'fastify';
import { AuthError, ValidationError } from '../../lib/errors.js';

export interface AdminActorContext {
  actorUserId: string;
  ipAddress: string | null;
}

/**
 * Normalizes an IP address string for PostgreSQL `inet` columns, returning null if invalid.
 */
export function normalizeAuditIp(ip?: string | null): string | null {
  if (!ip) {
    return null;
  }

  const trimmed = ip.trim().replace(/^::ffff:/, '');
  return isIP(trimmed) !== 0 ? trimmed : null;
}

export function extractAdminActor(request: FastifyRequest): AdminActorContext {
  if (!request.user) {
    throw new AuthError('Authentication required', 'UNAUTHORIZED');
  }

  return {
    actorUserId: request.user.id,
    ipAddress: normalizeAuditIp(request.ip),
  };
}

/**
 * Converts an optional ISO datetime string or null into a Date | null for DB persistence.
 */
export function parseOptionalDate(value: string | null | undefined): Date | null | undefined {
  if (value === undefined) {
    return undefined;
  }
  return value === null ? null : new Date(value);
}

/**
 * Serializes a DB entity record into a plain JSON-safe object for audit_logs snapshots.
 */
export function toAuditSnapshot<T extends object>(record: T): Record<string, unknown> {
  const snapshot: Record<string, unknown> = {};

  for (const [key, value] of Object.entries(record)) {
    if (value instanceof Date) {
      snapshot[key] = value.toISOString();
    } else {
      snapshot[key] = value;
    }
  }

  return snapshot;
}

/**
 * Validates and normalizes a staging R2 object key under the `staging/` prefix.
 */
export function normalizeStagingKey(rawKey: string): string {
  const trimmed = rawKey.trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed || trimmed.includes('..') || !trimmed.startsWith('staging/')) {
    throw new ValidationError('Invalid staging object key', [
      {
        field: 'stagingKey',
        issue: 'INVALID_STAGING_KEY',
        message: 'stagingKey must reference an object inside the staging/ prefix',
      },
    ]);
  }
  return trimmed;
}
