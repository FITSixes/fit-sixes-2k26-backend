import { randomUUID } from 'node:crypto';
import type { LightMyRequestResponse } from 'fastify';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import type { UserRole } from '../../src/config/constants.js';
import type { EmailToken, Session, User } from '../../src/db/schema/index.js';
import { emailTokens, sessions, users } from '../../src/db/schema/index.js';
import { signAccessToken } from '../../src/services/token.service.js';

export interface ParsedCookie {
  name: string;
  value: string;
  raw: string;
}

export function extractCookies(response: LightMyRequestResponse): Record<string, ParsedCookie> {
  const rawHeader = response.headers['set-cookie'];
  const list = Array.isArray(rawHeader) ? rawHeader : rawHeader ? [rawHeader] : [];
  const result: Record<string, ParsedCookie> = {};

  for (const entry of list) {
    const [pair] = entry.split(';');
    if (!pair) continue;
    const eqIndex = pair.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = pair.slice(0, eqIndex).trim();
    const value = decodeURIComponent(pair.slice(eqIndex + 1).trim());
    result[name] = { name, value, raw: entry };
  }

  return result;
}

export async function createBearerAuthHeader(params: {
  userId: string;
  role?: UserRole;
  emailVerified?: boolean;
}): Promise<{ authorization: string; token: string }> {
  const token = await signAccessToken({
    userId: params.userId,
    role: params.role ?? 'CAPTAIN',
    emailVerified: params.emailVerified ?? true,
  });

  return {
    authorization: `Bearer ${token}`,
    token,
  };
}

interface TableStoreMap {
  users: User[];
  sessions: Session[];
  emailTokens: EmailToken[];
}

const SNAKE_TO_CAMEL: Record<string, string> = {
  id: 'id',
  email: 'email',
  password_hash: 'passwordHash',
  full_name: 'fullName',
  phone: 'phone',
  organization_type: 'organizationType',
  organization_name: 'organizationName',
  role: 'role',
  email_verified_at: 'emailVerifiedAt',
  is_active: 'isActive',
  last_login_at: 'lastLoginAt',
  created_at: 'createdAt',
  updated_at: 'updatedAt',
  user_id: 'userId',
  refresh_token_hash: 'refreshTokenHash',
  user_agent: 'userAgent',
  ip_address: 'ipAddress',
  expires_at: 'expiresAt',
  revoked_at: 'revokedAt',
  purpose: 'purpose',
  token_hash: 'tokenHash',
  consumed_at: 'consumedAt',
};

const dialect = new PgDialect();

function stripOuterParens(expr: string): string {
  let trimmed = expr.trim();
  while (trimmed.startsWith('(') && trimmed.endsWith(')')) {
    let depth = 0;
    let wrapsWhole = true;
    for (let i = 0; i < trimmed.length; i++) {
      if (trimmed[i] === '(') depth++;
      else if (trimmed[i] === ')') depth--;
      if (depth === 0 && i < trimmed.length - 1) {
        wrapsWhole = false;
        break;
      }
    }
    if (!wrapsWhole) break;
    trimmed = trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function splitTopLevelAnd(sqlText: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  const lower = sqlText.toLowerCase();

  for (let i = 0; i < sqlText.length; i++) {
    const ch = sqlText[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (depth === 0 && lower.startsWith(' and ', i)) {
      parts.push(sqlText.slice(start, i));
      i += 4;
      start = i + 1;
    }
  }
  parts.push(sqlText.slice(start));
  return parts.map(stripOuterParens).filter(Boolean);
}

function resolveColumnName(lhs: string): { key: string; isLower: boolean } {
  const clean = lhs.trim();
  const lowerMatch = clean.match(/^lower\((.+)\)$/i);
  const inner = (lowerMatch?.[1] ?? clean).trim();
  const parts = inner.split('.');
  const rawCol = (parts[parts.length - 1] ?? inner).replace(/"/g, '').trim();
  return {
    key: SNAKE_TO_CAMEL[rawCol] ?? rawCol,
    isLower: Boolean(lowerMatch),
  };
}

function matchesWhere(row: Record<string, unknown>, whereSql?: SQL): boolean {
  if (!whereSql) return true;
  const { sql: querySql, params } = dialect.sqlToQuery(whereSql);
  const clauses = splitTopLevelAnd(stripOuterParens(querySql));

  for (const clause of clauses) {
    const isNullMatch = clause.match(/^(.+?)\s+is\s+null$/i);
    if (isNullMatch?.[1]) {
      const { key } = resolveColumnName(isNullMatch[1]);
      if (row[key] !== null && row[key] !== undefined) {
        return false;
      }
      continue;
    }

    const eqMatch = clause.match(/^(.+?)\s*=\s*\$(\d+)$/);
    if (eqMatch?.[1] && eqMatch[2]) {
      const { key, isLower } = resolveColumnName(eqMatch[1]);
      const expected = params[Number(eqMatch[2]) - 1];
      const actual = row[key];
      const normalizedActual =
        isLower && typeof actual === 'string' ? actual.toLowerCase() : actual;
      if (normalizedActual !== expected) {
        return false;
      }
      continue;
    }

    const gtMatch = clause.match(/^(.+?)\s*>\s*\$(\d+)$/);
    if (gtMatch?.[1] && gtMatch[2]) {
      const { key } = resolveColumnName(gtMatch[1]);
      const expected = params[Number(gtMatch[2]) - 1];
      const actual = row[key];
      if (actual instanceof Date || expected instanceof Date || typeof expected === 'string') {
        const actualMs = actual instanceof Date ? actual.getTime() : new Date(String(actual)).getTime();
        const expectedMs =
          expected instanceof Date ? expected.getTime() : new Date(String(expected)).getTime();
        if (!(actualMs > expectedMs)) return false;
      } else if (!(Number(actual) > Number(expected))) {
        return false;
      }
      continue;
    }
  }

  return true;
}

function pickFields<T extends Record<string, unknown>>(
  row: T,
  selection?: Record<string, unknown>,
): Record<string, unknown> {
  if (!selection) {
    return { ...row };
  }
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(selection)) {
    out[key] = row[key];
  }
  return out;
}

/**
 * Creates a stateful, transaction-capable in-memory Drizzle mock for auth integration tests.
 */
export function createInMemoryAuthDb() {
  const store: TableStoreMap = {
    users: [],
    sessions: [],
    emailTokens: [],
  };

  function getTableRows(table: unknown): Record<string, unknown>[] {
    if (table === users) return store.users as unknown as Record<string, unknown>[];
    if (table === sessions) return store.sessions as unknown as Record<string, unknown>[];
    if (table === emailTokens) return store.emailTokens as unknown as Record<string, unknown>[];
    throw new Error('Unsupported table in in-memory auth DB mock');
  }

  function createExecutor() {
    return {
      execute: async () => [{ '?column?': 1 }],
      select: (selection?: Record<string, unknown>) => ({
        from: (table: unknown) => {
          let whereClause: SQL | undefined;
          let maxRows: number | undefined;

          const run = () => {
            const rows = getTableRows(table).filter((r) => matchesWhere(r, whereClause));
            const sliced = maxRows !== undefined ? rows.slice(0, maxRows) : rows;
            return sliced.map((r) => pickFields(r, selection));
          };

          const chain = {
            where: (cond: SQL) => {
              whereClause = cond;
              return chain;
            },
            limit: (n: number) => {
              maxRows = n;
              return Promise.resolve(run());
            },
            then: <TResult1 = Record<string, unknown>[], TResult2 = never>(
              onfulfilled?: ((value: Record<string, unknown>[]) => TResult1 | PromiseLike<TResult1>) | null,
              onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
            ) => Promise.resolve(run()).then(onfulfilled, onrejected),
          };

          return chain;
        },
      }),
      insert: (table: unknown) => ({
        values: (values: Record<string, unknown> | Record<string, unknown>[]) => {
          const items = Array.isArray(values) ? values : [values];
          const now = new Date();
          const inserted: Record<string, unknown>[] = [];
          const rows = getTableRows(table);

          for (const item of items) {
            if (table === users) {
              const email = String(item.email ?? '').toLowerCase();
              if (store.users.some((u) => u.email.toLowerCase() === email)) {
                const err = new Error('duplicate key value violates unique constraint') as Error & {
                  code: string;
                };
                err.code = '23505';
                throw err;
              }
              const row: Record<string, unknown> = {
                id: randomUUID(),
                role: 'CAPTAIN',
                isPartner: false,
                emailVerifiedAt: null,
                isActive: true,
                lastLoginAt: null,
                createdAt: now,
                updatedAt: now,
                ...item,
              };
              rows.push(row);
              inserted.push(row);
            } else if (table === sessions) {
              const row: Record<string, unknown> = {
                id: randomUUID(),
                userAgent: null,
                ipAddress: null,
                revokedAt: null,
                createdAt: now,
                ...item,
              };
              rows.push(row);
              inserted.push(row);
            } else if (table === emailTokens) {
              const row: Record<string, unknown> = {
                id: randomUUID(),
                consumedAt: null,
                createdAt: now,
                ...item,
              };
              rows.push(row);
              inserted.push(row);
            }
          }

          return {
            returning: (selection?: Record<string, unknown>) =>
              Promise.resolve(inserted.map((r) => pickFields(r, selection))),
            then: <TResult1 = void, TResult2 = never>(
              onfulfilled?: ((value: void) => TResult1 | PromiseLike<TResult1>) | null,
              onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
            ) => Promise.resolve().then(onfulfilled, onrejected),
          };
        },
      }),
      update: (table: unknown) => ({
        set: (updates: Record<string, unknown>) => ({
          where: (cond: SQL) => {
            const rows = getTableRows(table);
            const updated: Record<string, unknown>[] = [];

            for (const row of rows) {
              if (matchesWhere(row, cond)) {
                Object.assign(row, updates);
                updated.push(row);
              }
            }

            return {
              returning: (selection?: Record<string, unknown>) =>
                Promise.resolve(updated.map((r) => pickFields(r, selection))),
              then: <TResult1 = void, TResult2 = never>(
                onfulfilled?: ((value: void) => TResult1 | PromiseLike<TResult1>) | null,
                onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
              ) => Promise.resolve().then(onfulfilled, onrejected),
            };
          },
        }),
      }),
    };
  }

  const db = createExecutor();

  async function withTransaction<T>(fn: (tx: ReturnType<typeof createExecutor>) => Promise<T>): Promise<T> {
    const snapshot: TableStoreMap = {
      users: store.users.map((u) => ({ ...u })),
      sessions: store.sessions.map((s) => ({ ...s })),
      emailTokens: store.emailTokens.map((t) => ({ ...t })),
    };

    try {
      return await fn(createExecutor());
    } catch (error) {
      store.users = snapshot.users;
      store.sessions = snapshot.sessions;
      store.emailTokens = snapshot.emailTokens;
      throw error;
    }
  }

  return {
    store,
    db,
    withTransaction,
    reset: () => {
      store.users = [];
      store.sessions = [];
      store.emailTokens = [];
    },
  };
}
