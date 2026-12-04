import type { User } from '../../db/schema/index.js';

const PUBLIC_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'yahoo.com',
  'ymail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'msn.com',
  'icloud.com',
  'me.com',
  'aol.com',
  'zoho.com',
  'proton.me',
  'protonmail.com',
]);

type CompanyUser = Pick<User, 'email' | 'organizationName'>;

function workEmailDomain(user: CompanyUser): string | null {
  const domain = user.email.slice(user.email.lastIndexOf('@') + 1).toLowerCase();
  return PUBLIC_EMAIL_DOMAINS.has(domain) ? null : domain;
}

function normalizedName(user: CompanyUser): string {
  return user.organizationName.trim().replace(/\s+/g, ' ').toLowerCase();
}

/** Work email domain when there is one, otherwise the company name. */
export function companyKey(user: CompanyUser): string {
  return workEmailDomain(user) ?? normalizedName(user);
}

/**
 * Work accounts match on domain only, so nobody can block a company by typing its name into a free-email account.
 */
export function isSameCompany(user: CompanyUser, other: CompanyUser): boolean {
  const domain = workEmailDomain(user);
  return domain
    ? workEmailDomain(other) === domain
    : normalizedName(other) === normalizedName(user);
}
