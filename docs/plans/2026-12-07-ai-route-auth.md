---
title: Auth on AI routes (service-token 401s, session checks)
status: done   # draft → active → done
owner: Trevor
created: 2026-12-07
---

# Auth on AI routes

## Problem and outcome
Every model call goes through AI Gateway (`getAnthropic()`), so any request that gets past a route's auth check costs Gateway/Anthropic usage. Two gaps exist today:

- **Service-token routes return 500, not 401.** `verifyServiceToken` (`app/lib/auth.ts`) throws an error with `status = 401` on a missing or wrong `X-LMS-Service-Token`. Four routes call it outside any `try`, so Next turns the throw into a 500: `v1/tools/make_quiz`, `v1/tools/grade_submission`, `v1/tools/run_code` and `v1/knowledge/search`. This was seen on Preview in runtime log request `tsc7n-1796266655500-f7f22880e76d`. `v1/chat.stream` already catches the error and returns its `status`.
- **Learner AI routes don't check the session.** `v1/challenges/[slug]/hint`, `v1/challenges/[slug]/try-again` and `api/tutor` rely only on the middleware's cookie-presence check. A stale or forged cookie reaches the model call.

When this is done:
- A bad or missing service token gets a JSON 401 from every `/api/v1` service route, before the body is read or any model or DB call is made.
- The three learner routes return a JSON 401 unless `getSessionUserId(req)` resolves a user.
- Production deliberately has no `TUTOR_SERVICE_TOKENS`, and that is documented.

## Acceptance criteria
1. **Service-token 401.** For each of `make_quiz`, `grade_submission`, `run_code` and `knowledge/search`: given no `X-LMS-Service-Token` header, or a token not in `TUTOR_SERVICE_TOKENS`, `POST` returns status 401 with body `{ "error": "Unauthorized" }`. The model client (`getAnthropic`), `searchKnowledge` and `fetch` to `RUNNER_URL` are not called.
2. **Valid token unchanged.** With a valid token, `make_quiz` and `grade_submission` still return 200 with the same shape as today. The existing tests in `model-routing.test.ts` stay green and unmodified.
3. **chat.stream pinned.** `chat.stream` with a bad token returns 401 and does not call the model. This is current behaviour; the test locks it in.
4. **Session 401.** For each of `hint`, `try-again` and `tutor`: when `getSessionUserId` returns `null`, `POST` returns 401 with body `{ "error": "Unauthorized" }`, and neither `prisma.challenge.findUnique` nor the model client is called.
5. **Session OK unchanged.** When `getSessionUserId` returns a user id, the three routes behave as today. The existing tests in `model-routing.test.ts` pass, with the session mock returning a user.
6. **Production token decision documented.** `docs/AI_GATEWAY.md` (or `docs/SETUP.md`) states that `TUTOR_SERVICE_TOKENS` is Preview-only by choice, that Production `/api/v1` service routes return 401 until an LMS is connected, and how to add a token (`vercel env add TUTOR_SERVICE_TOKENS production`).
7. **`auth.ts` untouched.** `app/lib/auth.ts` is unchanged (CLAUDE.md boundary): `git diff main -- apps/web/app/lib/auth.ts` is empty.

## Out of scope
- Adding a Production `TUTOR_SERVICE_TOKENS` or connecting an LMS.
- Rotating the Preview token. That's tracked separately, and the owner does it.
- Per-user rate limits or budgets (factory roadmap Phase 2).
- Fixing other things in these routes: `catch {}` around `ensureJapaneseOrThrow` in `chat.stream`, and `any` casts.
- Changing `middleware.ts` or its public route list.
- `/api/variants`, which is public by design in the middleware and unrelated to the session.

## Design
**New `apps/web/app/lib/service-auth.ts`.** It wraps the existing check without changing `auth.ts`:
```ts
import { NextRequest, NextResponse } from "next/server";
import { verifyServiceToken } from "./auth";

/** Returns a 401 response if the LMS service token is missing or invalid, otherwise null. */
export function serviceTokenError(req: NextRequest): NextResponse | null;
```
- It calls `verifyServiceToken(req)` inside `try`.
- If the error carries `status === 401`, it returns `NextResponse.json({ error: "Unauthorized" }, { status: 401 })`.
- Any other error is rethrown. Swallowing errors isn't allowed (workflow "Never" list).

**The four service routes.** Replace `verifyServiceToken(req);` with:
```ts
const denied = serviceTokenError(req);
if (denied) return denied;
```

**Learner routes.** In `hint`, `try-again` and `tutor`, before reading the body, add the same pattern `progress/route.ts` uses:
```ts
const userId = await getSessionUserId(req);
if (!userId) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
```
- `hint` and `try-again` currently type `req` as `Request`, which `getSessionUserId(req: Request)` accepts.
- `userId` isn't used further. These routes don't store per-user data, and the request body never supplies a `userId` (CLAUDE.md).

**Documentation.** Add a short "Service token (LMS)" note to `docs/AI_GATEWAY.md` covering the inbound and outbound directions and the Production decision.

**CLAUDE.md boundaries that apply:**
- Use `getSessionUserId` for users.
- Don't repurpose `auth.ts`.
- Real authorization happens in route handlers.

## Risks and unknowns
| Risk | How we'll check it |
|---|---|
| The learner UI breaks for signed-in users (for example, a client fetch that doesn't send cookies) | `ChallengeHelper.tsx` and `ChatPanel.tsx` use same-origin `fetch`, which sends cookies by default. After slice 3, check on Preview while signed in: hint and tutor return 200. While signed out, the page's calls get 401 (already true through the middleware). |
| `getSessionUserId` adds a DB round trip per hint/tutor call | It's one session lookup before a multi-second model call; accepted. Note the latency in the Preview check. |
| A non-401 error from `verifyServiceToken` gets masked | The helper only maps `status === 401`; a test asserts that other errors rethrow. |
| Existing route tests break because they don't mock the session | Slice 3 adds a `@/lib/session` mock that returns a user in `model-routing.test.ts`. The tests' assertions are not changed. |

## Test plan
| Criterion | Test file | What it asserts |
|---|---|---|
| 1 | `app/lib/service-auth.test.ts` | Missing or wrong token → 401 with `{error:"Unauthorized"}`. Valid token → `null`. A non-401 error rethrows. |
| 1 | `app/api/service-token-guard.test.ts` (new) | `it.each` over the 4 routes × {no header, wrong token}: status 401, JSON body, and the `getAnthropic`, `searchKnowledge` and `fetch` mocks not called. |
| 2 | `app/api/model-routing.test.ts` (existing, unmodified assertions) | Valid-token smart routes still 200. |
| 3 | `app/api/service-token-guard.test.ts` | `chat.stream` with a wrong token → 401, `getAnthropic` not called. |
| 4 | `app/api/session-guard.test.ts` (extend) | `it.each` over hint, try-again and tutor with `getSessionUserId` → `null`: 401, `findUnique` and `getAnthropic` not called. |
| 5 | `app/api/model-routing.test.ts` | Existing fast-route tests pass, with a session mock returning `'user-1'`. |
| 6 | Doc review in `/review` | The AI_GATEWAY.md section exists and names the decision. |
| 7 | Checked in `/ship` | `git diff main -- apps/web/app/lib/auth.ts` is empty. |

**Eval impact:** none. No prompt or model settings change. These are auth gates in front of the model calls.

## Tasks
- [x] 1. **Service-token helper and the 4 routes.** Add `service-auth.ts` and its test, a new `service-token-guard.test.ts` (including the `chat.stream` pin), and switch `make_quiz`, `grade_submission`, `run_code` and `knowledge/search` to the helper. (AC 1, 2, 3, 7)
- [x] 2. **Session check on hint, try-again and tutor.** Extend `session-guard.test.ts`, add the session mock to `model-routing.test.ts`, and add the check to the 3 routes. (AC 4, 5)
- [x] 3. **Docs and Preview check.** Add the service-token note and Production decision to `docs/AI_GATEWAY.md`. Push the PR. On its Preview:
  - `make_quiz` with no token → 401 (was 500);
  - hint and tutor while signed in → 200;
  - the same calls with a junk session cookie → 401.
  (AC 6, plus a live check of 1 and 4)

## Decisions log
- 2026-12-07: Production `TUTOR_SERVICE_TOKENS` stays unset. No LMS is connected (no Production token, and no `/api/v1` traffic in Gateway usage), so Production service routes should reject every call. Owner approved plan A on 2026-12-07.
- 2026-12-07: All four uncaught service routes are fixed, not only the two model routes, because it's the same bug. A wrapper in a new file keeps `auth.ts` unchanged, per CLAUDE.md.
- 2026-12-07: Slice 1 (`ce1d21d`). `chat.stream` keeps calling `verifyServiceToken` directly: its existing catch already returns 401, and the new test pins that, so it was left as is.
- 2026-12-07: Slice 2 (`3895aee`). `hint` and `try-again` return `Response.json(...)`, since they already use the web `Response` and don't import `NextResponse`; `tutor` uses `NextResponse.json`. Both give the same JSON 401.
- 2026-12-07: Slice 3 (`4e5d620`), checked on Preview `dpl_8QEX3XjPDPKauJTaYqykbSvWs63j` from the owner's browser (the Preview is behind Vercel Authentication; `vercel curl` was not used because it may create a protection-bypass secret).
  - `make_quiz` with no token: 401 `{"error":"Unauthorized"}`, 951 ms. Before this change: 500.
  - `tutor` signed in: 200 in 5.8 s with a real tutor reply (runtime log request `ppnkr-1796619365353-63b6113f37bb`).
  - `hint` signed in: 404 "Not found", 1.1 s. It passed the session check; `html-001` isn't a `Challenge` row. No UI page calls `hint` today (`ChallengeHelper` is unused).
  - `tutor` in a signed-out window with cookie `__Secure-better-auth.session_token=junk.junk`: 401 `{"error":"Unauthorized"}`. better-auth 1.7.29's `getSessionCookie` accepts any value under that name, so the middleware let it through and the 401 came from the route's `getSessionUserId` check.
- 2026-12-09: Status set to `done`. Every task is ticked and the work merged as #10 (`1032451`). Checked on `main` at `3548d48`: `session-guard.test.ts` and `service-token-guard.test.ts` pass (19 cases covering AC 1, 3 and 4).
