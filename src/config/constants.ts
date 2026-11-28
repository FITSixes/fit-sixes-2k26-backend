export const COOKIE_NAMES = {
  ACCESS: 'fs_access',
  REFRESH: 'fs_refresh',
} as const;

export const TOKEN_TTL_SECONDS = {
  ACCESS: 15 * 60,
  REFRESH: 7 * 24 * 60 * 60,
  EMAIL_VERIFY: 24 * 60 * 60,
  PASSWORD_RESET: 60 * 60,
} as const;

export const TOKEN_TTL_MS = {
  ACCESS: TOKEN_TTL_SECONDS.ACCESS * 1000,
  REFRESH: TOKEN_TTL_SECONDS.REFRESH * 1000,
  EMAIL_VERIFY: TOKEN_TTL_SECONDS.EMAIL_VERIFY * 1000,
  PASSWORD_RESET: TOKEN_TTL_SECONDS.PASSWORD_RESET * 1000,
} as const;

export const RATE_LIMIT_PRESETS = {
  AUTH_STRICT: {
    max: 10,
    timeWindow: 15 * 60 * 1000,
  },
  RESEND_VERIFICATION: {
    max: 3,
    timeWindow: 15 * 60 * 1000,
  },
  PAYMENT_SLIP_UPLOAD: {
    max: 10,
    timeWindow: 60 * 60 * 1000,
  },
  PUBLIC_READ: {
    max: 120,
    timeWindow: 60 * 1000,
  },
  LIVE_SCORING: {
    max: 60,
    timeWindow: 60 * 1000,
  },
} as const;

export const PAGINATION_DEFAULTS = {
  PAGE: 1,
  LIMIT: 20,
  MAX_LIMIT: 100,
} as const;

export const USER_ROLES = ['CAPTAIN', 'SCORER', 'REVIEWER', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const ARGON2_OPTIONS = {
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export const UPLOAD_LIMITS = {
  SLIP_MAX_BYTES: 5 * 1024 * 1024,
  CMS_MAX_BYTES: 10 * 1024 * 1024,
  MULTIPART_MAX_BYTES: 4 * 1024 * 1024,
} as const;
