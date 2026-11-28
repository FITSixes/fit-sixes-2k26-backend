import argon2 from 'argon2';
import { eq, sql } from 'drizzle-orm';
import { ARGON2_OPTIONS } from '../../config/constants.js';
import { env } from '../../config/env.js';
import { db } from '../index.js';
import { users } from '../schema/index.js';

const ADMIN_EMAIL = 'admin@fitsixes.lk';

export async function seedAdmin(): Promise<string> {
  const existing = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(sql`lower(${users.email})`, ADMIN_EMAIL))
    .limit(1);

  if (existing[0]) {
    console.log(`[seed] Admin user already exists (${ADMIN_EMAIL})`);
    return existing[0].id;
  }

  const rawPassword = env.ADMIN_SEED_PASSWORD ?? 'ChangeMe123!@#';
  if (!env.ADMIN_SEED_PASSWORD) {
    if (env.NODE_ENV === 'production') {
      throw new Error('ADMIN_SEED_PASSWORD must be set when seeding in production');
    }
    console.warn('[seed] ADMIN_SEED_PASSWORD not set; using default development seed password');
  }

  const passwordHash = await argon2.hash(rawPassword, {
    type: argon2.argon2id,
    ...ARGON2_OPTIONS,
  });

  const [created] = await db
    .insert(users)
    .values({
      email: ADMIN_EMAIL,
      passwordHash,
      fullName: 'FIT Sixes Admin',
      phone: '+94770000000',
      organizationType: 'INTERNAL',
      organizationName: "IT Faculty Students' Union, University of Moratuwa",
      role: 'ADMIN',
      emailVerifiedAt: new Date(),
      isActive: true,
    })
    .returning({ id: users.id });

  if (!created) {
    throw new Error('Failed to insert initial admin user');
  }

  console.log(`[seed] Created initial admin user (${ADMIN_EMAIL})`);
  return created.id;
}
