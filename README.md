# FIT Sixes 2K26 — Backend API

Backend API for the **FIT Sixes 2K26** cricket tournament platform organized by the IT Faculty Students' Union, University of Moratuwa.

## Stack

- **Runtime:** Node.js 22+ (ESM) + TypeScript
- **HTTP Framework:** Fastify 5 (`fastify-type-provider-zod`)
- **Database:** Neon Serverless PostgreSQL + Drizzle ORM
- **Deployment:** Vercel Functions (`api/index.ts`)
- **Testing:** Vitest (`fastify.inject()`)

## Local Setup

1. Copy `.env.example` to `.env` and populate Neon, JWT, Cookie, Resend, and R2 variables.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run database migrations & seed:
   ```bash
   npm run db:migrate
   npm run db:seed:dev
   ```
4. Start development server:
   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` — Run local Fastify dev server with `tsx watch`
- `npm run typecheck` — Run TypeScript compiler type checking
- `npm run lint` — Run ESLint
- `npm run build` — Compile `src/` to `dist/`
- `npm test` — Run Vitest unit & integration tests
- `npm run db:generate` — Generate Drizzle SQL migrations
- `npm run db:migrate` — Apply SQL migrations to Neon
- `npm run db:seed` / `npm run db:seed:dev` — Seed initial admin + 2026 config (and optional dev CMS data)
