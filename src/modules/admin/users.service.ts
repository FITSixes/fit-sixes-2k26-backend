import { and, asc, desc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { users, type User } from '../../db/schema/index.js';
import { NotFoundError } from '../../lib/errors.js';
import { paginatedQuery, parsePagination, parseSortOrder } from '../../lib/pagination.js';
import type { PaginationMeta } from '../../lib/response.js';
import { writeAuditLog } from '../../services/audit.service.js';
import { revokeAllUserSessions } from '../../services/session.service.js';
import type { AdminUsersQuery, UpdateUserPartnerBody, UpdateUserRoleBody } from './admin.schemas.js';
import type { AdminActorContext } from './admin.utils.js';

export interface AdminUserPublic {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  organizationType: User['organizationType'];
  organizationName: string;
  isPartner: boolean;
  role: User['role'];
  emailVerifiedAt: Date | null;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const USER_SORT_FIELDS = [
  'createdAt',
  'updatedAt',
  'fullName',
  'email',
  'role',
  'lastLoginAt',
] as const;

const USER_SORT_COLUMNS = {
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
  fullName: users.fullName,
  email: users.email,
  role: users.role,
  lastLoginAt: users.lastLoginAt,
} as const;

const ADMIN_USER_PUBLIC_COLUMNS = {
  id: users.id,
  email: users.email,
  fullName: users.fullName,
  phone: users.phone,
  organizationType: users.organizationType,
  organizationName: users.organizationName,
  isPartner: users.isPartner,
  role: users.role,
  emailVerifiedAt: users.emailVerifiedAt,
  isActive: users.isActive,
  lastLoginAt: users.lastLoginAt,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

function toAdminUserPublic(user: AdminUserPublic): AdminUserPublic {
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
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

/**
 * Returns a paginated, searchable list of user accounts with safe public fields only (never passwordHash).
 */
export async function listAdminUsers(
  query: AdminUsersQuery,
): Promise<{ items: AdminUserPublic[]; pagination: PaginationMeta }> {
  const conditions: SQL[] = [];

  if (query.role !== undefined) {
    conditions.push(eq(users.role, query.role));
  }
  if (query.isActive !== undefined) {
    conditions.push(eq(users.isActive, query.isActive));
  }
  if (query.search !== undefined) {
    const pattern = `%${query.search}%`;
    const searchCondition = or(
      ilike(users.email, pattern),
      ilike(users.fullName, pattern),
      ilike(users.organizationName, pattern),
    );
    if (searchCondition) {
      conditions.push(searchCondition);
    }
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const { page, limit } = parsePagination({ page: query.page, limit: query.limit });
  const { field, direction } = parseSortOrder(query.sort, USER_SORT_FIELDS, 'createdAt', 'desc');
  const sortColumn = USER_SORT_COLUMNS[field];
  const primaryOrder = direction === 'asc' ? asc(sortColumn) : desc(sortColumn);

  const result = await paginatedQuery({
    page,
    limit,
    fetchItems: ({ limit: pageLimit, offset }) =>
      db
        .select(ADMIN_USER_PUBLIC_COLUMNS)
        .from(users)
        .where(whereClause)
        .orderBy(primaryOrder, desc(users.createdAt))
        .limit(pageLimit)
        .offset(offset),
    fetchCount: async () => {
      const [row] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(users)
        .where(whereClause);
      return row?.count ?? 0;
    },
  });

  return {
    items: result.items.map(toAdminUserPublic),
    pagination: result.pagination,
  };
}

export async function updateUserRole(
  userId: string,
  input: UpdateUserRoleBody,
  actor: AdminActorContext,
): Promise<AdminUserPublic> {
  const [before] = await db.select().from(users).where(eq(users.id, userId)).limit(1);

  if (!before) {
    throw new NotFoundError('User not found');
  }

  const [updated] = await db
    .update(users)
    .set({
      role: input.role,
      updatedAt: new Date(),
    })
    .where(eq(users.id, userId))
    .returning();

  if (!updated) {
    throw new NotFoundError('User not found');
  }

  await revokeAllUserSessions(userId);

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'USER_ROLE_CHANGED',
    entityType: 'user',
    entityId: userId,
    beforeState: { role: before.role },
    afterState: { role: updated.role },
    ipAddress: actor.ipAddress,
  });

  return toAdminUserPublic(updated);
}

/**
 * Marks an account as a Platinum, Gold or Silver partner, letting it register company teams outside the standard plans.
 */
export async function updateUserPartner(
  userId: string,
  input: UpdateUserPartnerBody,
  actor: AdminActorContext,
): Promise<AdminUserPublic> {
  const [before] = await db.select().from(users).where(eq(users.id, userId)).limit(1);

  if (!before) {
    throw new NotFoundError('User not found');
  }

  const [updated] = await db
    .update(users)
    .set({ isPartner: input.isPartner, updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning();

  if (!updated) {
    throw new NotFoundError('User not found');
  }

  await writeAuditLog({
    actorUserId: actor.actorUserId,
    action: 'USER_PARTNER_CHANGED',
    entityType: 'user',
    entityId: userId,
    beforeState: { isPartner: before.isPartner },
    afterState: { isPartner: updated.isPartner },
    ipAddress: actor.ipAddress,
  });

  return toAdminUserPublic(updated);
}
