# aict: Claude Code instructions

AI Coding Interactive Tutor: a Next.js 15 coding-challenge platform. pnpm 9.15 monorepo (`apps/web`, `packages/*`), Node 24, Turborepo, deployed on Vercel (Root Directory `apps/web`). It is also the target repo (`FACTORY_REPO`) for the eve software factory in `../eve-software-factory-template`.

## Commands

| Purpose | Command |
|---|---|
| Install | `pnpm install --frozen-lockfile` |
| Full suite (same tasks Vercel CI runs) | `pnpm turbo run type-check test lint` |
| One test file | `pnpm --filter @aict/web exec vitest run app/<path>.test.ts` |
| One test case | add `-t "<test name>"` to the line above |
| Push schema to a database | `(cd apps/web && set -a && . ./.env.local && set +a && npx prisma db push)` (Prisma reads `.env`, not `.env.local`) |

## Boundaries

- **Auth is Better Auth.** Config in `apps/web/app/lib/auth-server.ts`, client in `app/lib/auth-client.ts`. Route handlers get the user with `getSessionUserId(req)` from `app/lib/session.ts`. Never read a `userId` from the request body or query string.
- `apps/web/app/lib/auth.ts` is the LMS service-token check (`verifyServiceToken`) for `/api/v1/*`. It is not user auth; don't overwrite or repurpose it.
- `apps/web/middleware.ts` only checks for the session cookie. Real authorization happens in each route handler.
- Users and sessions live in Postgres (`DATABASE_URL`), so the database is required even when `TASKS_SOURCE=local`.
- `apps/web/app/learn/{web,css,html,js}/` and `apps/web/data/` are learner-facing challenge content. Some starter code is broken on purpose; ESLint ignores it.
- Vercel CI runs the turbo tasks tagged `"ci"` in `turbo.json`. Don't tag persistent tasks (`dev`).
- Never edit `pnpm-lock.yaml` by hand. On a lockfile conflict, take the base branch's version and run `pnpm install`.
- Prisma is pinned at 5.22.0 across all packages. Keep them aligned.

## Engineering workflow

Follow the workflow and rules in this file for every change:

@.claude/workflow.md
