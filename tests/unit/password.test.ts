import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../../src/services/password.service.js';

describe('password.service', () => {
  it('hashes passwords with Argon2id and plan parameters (m=19456, t=2, p=1)', async () => {
    const hash = await hashPassword('StrongPass123!');

    expect(hash).toMatch(/^\$argon2id\$v=\d+\$m=19456,t=2,p=1\$/);
    expect(hash).not.toContain('StrongPass123!');
  });

  it('produces unique salted hashes for identical passwords', async () => {
    const hashA = await hashPassword('SameSecret99');
    const hashB = await hashPassword('SameSecret99');

    expect(hashA).not.toBe(hashB);
  });

  it('verifies matching passwords and rejects incorrect or malformed inputs', async () => {
    const hash = await hashPassword('CorrectHorseBattery9');

    expect(await verifyPassword(hash, 'CorrectHorseBattery9')).toBe(true);
    expect(await verifyPassword(hash, 'WrongPassword9')).toBe(false);
    expect(await verifyPassword(hash, '')).toBe(false);
    expect(await verifyPassword('', 'CorrectHorseBattery9')).toBe(false);
    expect(await verifyPassword('not-a-valid-argon2-hash', 'CorrectHorseBattery9')).toBe(false);
  });
});
