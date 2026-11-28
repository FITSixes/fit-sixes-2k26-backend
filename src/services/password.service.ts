import argon2 from 'argon2';
import { ARGON2_OPTIONS } from '../config/constants.js';

/**
 * Hashes a plain-text password using Argon2id with OWASP-recommended parameters.
 */
export async function hashPassword(plainPassword: string): Promise<string> {
  return argon2.hash(plainPassword, {
    type: argon2.argon2id,
    ...ARGON2_OPTIONS,
  });
}

/**
 * Verifies a plain-text password against a stored Argon2id hash.
 * Returns false rather than throwing if the hash is empty or malformed.
 */
export async function verifyPassword(hash: string, plainPassword: string): Promise<boolean> {
  if (!hash || !plainPassword) {
    return false;
  }

  try {
    return await argon2.verify(hash, plainPassword);
  } catch {
    return false;
  }
}
