# FIT Sixes 2K26 — Backend API

Backend API for the **FIT Sixes 2K26** cricket tournament platform organized by the IT Faculty Students' Union, University of Moratuwa.

## Stack

- **Runtime:** Node.js 22.x (ESM) + TypeScript (`NodeNext`)
- **HTTP Framework:** Fastify 5 (`fastify-type-provider-zod`)
- **Database:** Neon Serverless PostgreSQL + Drizzle ORM
- **Rate Limiting:** Upstash Redis (`REDIS_URL`, optional with in-memory fallback in dev/test)
- **Storage & Media:** Cloudflare R2 (`@aws-sdk/client-s3`) + `sharp`
- **Email:** Resend + React Email (`@react-email/components`, console fallback when unconfigured)
- **Deployment:** Vercel Functions (`api/index.ts`)
- **Testing:** Vitest (`fastify.inject()`)

## Local Setup

1. **Prerequisites:** Node.js `22.x` and npm.
2. **Environment variables:** Copy `.env.example` to `.env` and populate at minimum:
   - `DATABASE_URL` (Neon pooled `-pooler` connection string for runtime queries)
   - `DIRECT_DATABASE_URL` (Neon direct non-pooler connection string for `drizzle-kit` migrations)
   - `JWT_SECRET` and `COOKIE_SECRET` (at least 32 characters each)
   - `FRONTEND_URL`, `CORS_ORIGIN`, `REVALIDATION_SECRET`
   - Optional integrations: `REDIS_URL`, `RESEND_API_KEY`, `R2_*` / `CDN_BASE_URL`, `ADMIN_SEED_PASSWORD`
3. **Install dependencies:**
   ```bash
   npm install
   ```
4. **Apply migrations and seed data:**
   ```bash
   npm run db:migrate
   npm run db:seed:dev
   ```
5. **Start the development server:**
   ```bash
   npm run dev
   ```
   The API listens on `http://0.0.0.0:4000` by default (`PORT` / `HOST` configurable in `.env`).

## Neon Branching & Database Migrations

`src/db/index.ts` uses `DATABASE_URL` (Neon's `-pooler` endpoint via `@neondatabase/serverless`) for runtime HTTP and transactional WebSocket queries, while `drizzle.config.ts` prefers `DIRECT_DATABASE_URL` (falling back to `DATABASE_URL`) for schema migrations.

When working with Neon branches (e.g., `dev`, preview, or `prod`):

1. Point `.env` (or your branch environment) to that branch's pooled `DATABASE_URL` and direct `DIRECT_DATABASE_URL`.
2. After modifying `src/db/schema/*`, generate SQL migrations into `drizzle/`:
   ```bash
   npm run db:generate
   ```
3. Apply migrations to the target Neon branch:
   ```bash
   npm run db:migrate
   ```
4. Seed initial admin (`admin@fitsixes.lk`) and 2026 event configuration:
   - Development (includes sample winners, partners, media assets, stats, and announcement):
     ```bash
     npm run db:seed:dev
     ```
   - Production (requires `ADMIN_SEED_PASSWORD` to be set):
     ```bash
     npm run db:seed
     ```

## API Overview

- `GET /api/v1/health` — Database connectivity check (`SELECT 1`)
- `/api/v1/auth/*` — Auth lifecycle (`signup`, `login`, `refresh`, `logout`, `verify-email`, `resend-verification`, `forgot-password`, `reset-password`, `me`)
- `/api/v1/public/*` — Public CMS & landing endpoints (`landing`, `event-config`, `how-to-register`, `winners`, `partners`, `media`, `announcements`)
- `/api/v1/admin/*` — Authenticated RBAC-protected CMS CRUD (`ADMIN` / `REVIEWER`), R2 media presign, site stats, role governance, and audit logs

## Vercel Deployment

- `vercel.json` rewrites all incoming requests (`/(.*)`) to `/api/index` (`api/index.ts`, `maxDuration: 30`).
- `package.json` pins `"engines": { "node": "22.x" }` so Vercel executes functions on the Node.js 22.x runtime.
- `api/index.ts` caches the ready Fastify instance across warm function invocations and dispatches requests via `app.server.emit('request', req, res)`.
- `@vercel/node` traces `api/index.ts` -> `../src/app.js` and compiles `api/` + `src/` using the root `tsconfig.json` (`NodeNext` ESM), while `npm run build` (`tsc -p tsconfig.build.json`) compiles `src/` to `dist/` for standalone Node execution (`npm start`).
- Configure environment variables in Vercel Project Settings (`NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`, `COOKIE_SECRET`, `FRONTEND_URL`, `CORS_ORIGIN`, `REVALIDATION_SECRET`, `REDIS_URL`, `RESEND_API_KEY`, `EMAIL_FROM`, `R2_*`, `CDN_BASE_URL`) and run `npm run db:migrate` / `npm run db:seed` against your production Neon database.

## Scripts & Testing

- `npm run dev` — Run local Fastify dev server with `tsx watch`
- `npm run build` — Compile `src/` to `dist/` using `tsconfig.build.json`
- `npm start` — Run compiled server (`node dist/index.js`)
- `npm run typecheck` — Type-check `src/`, `api/`, `tests/`, and config files (`tsc --noEmit`)
- `npm run lint` / `npm run lint:fix` — Run ESLint across the repository
- `npm run format` — Format repository files with Prettier
- `npm run db:generate` — Generate Drizzle SQL migrations in `drizzle/`
- `npm run db:migrate` — Apply SQL migrations via `drizzle-kit migrate`
- `npm run db:push` — Push Drizzle schema directly (rapid prototyping only)
- `npm run db:studio` — Open Drizzle Studio
- `npm run db:seed` / `npm run db:seed:dev` — Seed admin + 2026 config (and optional dev CMS data)
- `npm test` — Run all Vitest unit & `fastify.inject()` integration tests (`tests/setup.ts` provides safe test defaults, no live DB required)
- `npm run test:watch` — Run Vitest in watch mode
- `npm run test:coverage` — Run Vitest with V8 coverage reporting
