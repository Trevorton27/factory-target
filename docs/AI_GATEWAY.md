# Model calls: AI Gateway virtual models

Every Claude call in this repo goes through Vercel AI Gateway's Anthropic Messages API (`https://ai-gateway.vercel.sh`). Code never names a real model, and the app has no Anthropic API key.

## How it fits together

| Piece | Where | What it does |
|---|---|---|
| `getAnthropic()` | `apps/web/app/lib/ai.ts` | The only place an `Anthropic` client is built. Call it per request. |
| `MODELS.fast` = `vmc/tutor-fast` | `ai.ts` | Hints, try-again, tutor, variants. Sent with `output_config.effort: "low"`. |
| `MODELS.smart` = `vmc/tutor-smart` | `ai.ts` | Grading, quizzes, `chat.stream`. Default effort. |
| `chooseModel(task)` | `apps/web/app/lib/router.ts` | `"small"` → fast, everything else → smart. |
| Virtual models | Vercel team `trevorton27s-projects`, AI Gateway | Decide which real model each alias uses, and its fallback. |
| Anthropic key (BYOK) | AI Gateway team settings | The Gateway calls Anthropic with it. The app never sees it. |

A guard test (`apps/web/app/lib/no-legacy-model-config.test.ts`) fails if code reads `ANTHROPIC_API_KEY`, `MODEL_FAST`, `MODEL_SMART` or `CLAUDE_MODEL`, or builds an `Anthropic` client outside `ai.ts`.

## Authentication

`getAnthropic()` picks the credential in this order:

1. **`AI_GATEWAY_API_KEY`**, if it's set. Use this when there's no Vercel login, such as CI or another machine.
2. **Otherwise, a Vercel OIDC token** from `@vercel/oidc`:
   - **On Vercel** (Preview and Production), the deployment provides it with each request. Nothing to configure.
   - **Locally**, it's minted from your Vercel CLI login for the linked project. Run `vercel login` and `vercel link` once (this writes `.vercel/project.json`). After that, `pnpm dev` works with no AI env vars at all.

There is no `ANTHROPIC_API_KEY`, and no model env var, anywhere in the app's config.

## Local development

```bash
vercel login          # once
vercel link           # once, from the repo root; pick the factory-target project
cd apps/web && pnpm dev
```

If you can't use the Vercel CLI, create an AI Gateway API key in the team's AI Gateway settings instead, and put it in `apps/web/.env.local` as `AI_GATEWAY_API_KEY=...`.

## Changing the model behind an alias

You don't need a code change or a redeploy; the change takes effect in about a minute.

```bash
vercel --scope trevorton27s-projects ai-gateway virtual-models inspect tutor-fast
vercel --scope trevorton27s-projects ai-gateway virtual-models update tutor-fast --model anthropic/claude-haiku-4.5
```

Current configuration (2026-12-03):

| Alias | Primary | Fallback |
|---|---|---|
| `tutor-fast` | `anthropic/claude-haiku-5.5` | `anthropic/claude-haiku-4.5` |
| `tutor-smart` | `anthropic/claude-sonnet-5.5` | `anthropic/claude-sonnet-5` |

Before you switch to a different model family, check each route's `max_tokens`. The fast and smart models think before answering, and each route's limit was set from measured reply sizes; the measurements are logged in `docs/plans/2026-12-03-ai-gateway-virtual-models.md`.

## Usage and debugging

```bash
vercel --scope trevorton27s-projects metrics --project factory-target --since 1h --json --data - <<'EOF'
{"metrics":{"n":{"metric":"vercel.ai_gateway.request.count","aggregation":"count"}},
 "outputs":["n"],
 "groupBy":["virtualModelSlug","aiModel","httpStatus","authMethod"]}
EOF
```

The metrics label every request from this project as `production`, with no deployment id, even when it came from a Preview or a local run. To tie a request to a deployment, match its `x-vercel-id` against the deployment's runtime logs.

## Who may call the model routes

The Gateway setup above covers **outbound** calls, from the app to the model. Each route also checks **inbound**: who is allowed to call it. Every call that gets past these checks spends Gateway and Anthropic usage.

| Routes | Caller | Check | Rejected with |
|---|---|---|---|
| `/api/v1/challenges/[slug]/hint`, `/api/v1/challenges/[slug]/try-again`, `/api/tutor` | A signed-in learner's browser | `getSessionUserId(req)` (Better Auth session) | `401 {"error":"Unauthorized"}` |
| `/api/v1/tools/make_quiz`, `/api/v1/tools/grade_submission`, `/api/v1/tools/run_code`, `/api/v1/knowledge/search`, `/api/v1/chat.stream` | An external LMS, server-to-server | `X-LMS-Service-Token` header, checked against `TUTOR_SERVICE_TOKENS` (comma-separated) by `serviceTokenError` in `app/lib/service-auth.ts` | `401 {"error":"Unauthorized"}` |
| `/api/variants` | Anyone (public in `middleware.ts`) | none | n/a |

**`TUTOR_SERVICE_TOKENS` is set in Preview only, on purpose.** No LMS is connected to this deployment, so in Production every service-token route returns 401. To connect an LMS, generate a long random token, add it with `vercel env add TUTOR_SERVICE_TOKENS production`, redeploy, and give the token to the LMS. No code change is needed. Before you do, consider an AI Gateway budget, because the LMS's calls are billed to this team.

## Evals

`workflow.md` requires the evals before any change to a prompt, a model setting (`max_tokens`, `effort`, `output_config`) or the model behind an alias.

```bash
vercel login && vercel link    # once, the same credentials as local dev
cd apps/web && pnpm eval       # all routes, about 2–3 minutes
pnpm eval evals/hint.eval.ts   # one route
```

- **What it runs:** the real route handlers with the real model, through `getAnthropic()`. Only the challenge database row, the learner session and the service token are faked. The cases are in `apps/web/evals/cases/`, which is a protected path.
- **What it checks:** deterministic checks per route, such as structured replies parsing, answers not leaking, replies being in Japanese with no letters from another script (such as Hangul), and replies not being cut off at `max_tokens`. Each route has a minimum pass count (floor), and the command fails only if a route drops below its floor.
- **Output:** a summary table, and `apps/web/evals/results/latest.json` (git-ignored) with the token totals and, for each case, the failure reasons and the first 2,000 characters of the reply.
- **Cost:** 28 model calls per full run, measured at about 29k input and 17k output tokens. About half the output is on `tutor-smart`. It's billed through the BYOK Anthropic key, so it shows as $0 in Gateway spend. It doesn't run in `pnpm test` or CI.
- **Baseline:** `docs/evals/baseline.md`. The `eval-gate` agent compares a run with it; only a person updates it.

## Scripts

`scripts/enhance-tasks-with-ai.ts` is a one-off content script at the repo root; nothing runs it automatically. It uses the same `getAnthropic()` and `MODELS.smart` as the app, so it runs with the same credentials as local dev. The guard test scans `scripts/` too, so no script can bring back an Anthropic key or its own client. Running it makes one `tutor-smart` call per task in the file it reads; its `max_tokens: 4096` has not been measured against the current model.
