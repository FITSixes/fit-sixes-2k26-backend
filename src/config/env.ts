import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import dotenv from 'dotenv';
import { z } from 'zod';

const isTest = process.env.NODE_ENV === 'test';

if (!isTest) {
  for (const filename of ['.env.local', '.env']) {
    const filePath = resolve(process.cwd(), filename);
    if (existsSync(filePath)) {
      dotenv.config({ path: filePath });
    }
  }
}

const optionalString = z
  .string()
  .optional()
  .transform((val) => (val && val.trim().length > 0 ? val.trim() : undefined));

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default(isTest ? 'silent' : 'info'),

  DATABASE_URL: isTest
    ? z
        .string()
        .min(1)
        .default('postgresql://postgres:postgres@localhost:5432/fitsixes_test')
    : z.string().min(1, 'DATABASE_URL is required'),
  DATABASE_URL_UNPOOLED: optionalString,
  DIRECT_DATABASE_URL: optionalString,

  REDIS_URL: optionalString,

  JWT_SECRET: isTest
    ? z.string().min(32).default('test-jwt-secret-key-that-is-at-least-32-chars')
    : z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  COOKIE_SECRET: isTest
    ? z.string().min(32).default('test-cookie-secret-key-that-is-at-least-32-chars')
    : z.string().min(32, 'COOKIE_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
  COOKIE_SAME_SITE: z.enum(['lax', 'none']).default('lax'),
  COOKIE_DOMAIN: optionalString,

  FRONTEND_URL: z.string().url().default('http://localhost:3000'),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  REVALIDATION_SECRET: z.string().default(''),

  EMAIL_PROVIDER: z.enum(['resend', 'smtp']).default('resend'),
  RESEND_API_KEY: optionalString,
  EMAIL_FROM: z.string().default('FIT Sixes 2K26 <noreply@fitsixes.lk>'),
  SMTP_HOST: optionalString,
  SMTP_PORT: z.coerce.number().int().positive().optional(),
  SMTP_USER: optionalString,
  SMTP_PASS: optionalString,

  R2_ENDPOINT: optionalString,
  R2_ACCESS_KEY_ID: optionalString,
  R2_SECRET_ACCESS_KEY: optionalString,
  R2_PUBLIC_BUCKET: z.string().default('fit-sixes-public'),
  R2_PRIVATE_BUCKET: z.string().default('fit-sixes-private'),
  CDN_BASE_URL: z.string().default('https://cdn.fitsixes.lk'),

  ADMIN_SEED_PASSWORD: optionalString,
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');
    console.error(`Invalid environment configuration:\n${formatted}`);
    throw new Error(`Invalid environment configuration:\n${formatted}`);
  }
  return parsed.data;
}

export const env: Env = loadEnv();
