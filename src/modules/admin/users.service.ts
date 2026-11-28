import { eq } from 'drizzle-orm';
import { db } from '../../db/index.js';
import { users, type User } from '../../db/schema/index.js';
import { NotFoundError } from '../../lib/errors.js';
import { writeAuditLog } from '../../services/audit.service.js';
import { revokeAllUserSessions } from '../../services/session.service.js';
import type { UpdateUserRoleBody } from './admin.schemas.js';
import type { AdminActorContext } from './admin.utils.js';

export interface AdminUserPublic {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  organizationType: User['organizationType'];
  organizationName: string;
  role: User['role'];
  emailVerifiedAt: Date | null;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function toAdminUserPublic(user: User): AdminUserPublic {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    organizationType: user.organizationType,
    organizationName: user.organizationName,
    role: user.role,
    emailVerifiedAt: user.emailVerifiedAt,
    isActive: user.isActive,
    lastLoginAt: user.lastLoginAt,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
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
