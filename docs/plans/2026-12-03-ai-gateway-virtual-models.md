---
title: Route model calls through AI Gateway virtual models
status: done   # draft → active → done
owner: Trevor
created: 2026-12-03
---

# Route model calls through AI Gateway virtual models

## Problem and outcome
Today seven call sites each build their own `Anthropic` client with `ANTHROPIC_API_KEY`. They pick models from three env vars (`MODEL_FAST`, `MODEL_SMART`, `CLAUDE_MODEL`) or a hardcoded id, and several fallback ids are retired or malformed (`claude-3-haiku-20240307`, `claude-3-5-sonnet-202410`, `claude-3-5-haiku-20241022`). Changing a model means changing an env var and redeploying.

When this plan is done:
- Every model call goes to AI Gateway (`https://ai-gateway.vercel.sh`) through one shared module and uses one of two fixed aliases, `vmc/tutor-fast` or `vmc/tutor-smart`.
- The real model behind each alias is changed in the Gateway, with no env change and no redeploy.
- On Vercel the app authenticates with the deployment's OIDC token, so it needs no Anthropic key.

## Acceptance criteria
1. **Shared module.** `apps/web/app/lib/ai.ts` exports:
   - `MODELS = { fast: "vmc/tutor-fast", smart: "vmc/tutor-smart" }`
   - `GATEWAY_BASE_URL = "https://ai-gateway.vercel.sh"`
   - `getAnthropic()`, which returns a client whose `baseURL` is `GATEWAY_BASE_URL`.
2. **Auth with a key.** Given `AI_GATEWAY_API_KEY` is set, `getAnthropic()` returns a client with `apiKey` set to that value and `authToken` set to `null`.
3. **Auth without a key.** Given `AI_GATEWAY_API_KEY` is unset:
   - `getAnthropic()` calls `getVercelOidcToken()` on every call and returns a client with `authToken` set to that token, sent as `Authorization: Bearer`.
   - `apiKey` is `null`, even when `ANTHROPIC_API_KEY` is still present in the environment. The SDK would otherwise read that variable by default.
   - If no token can be obtained, the error propagates; it is not swallowed.
4. **Fast routes.** `hint`, `try-again`, `tutor` and `variants` call the model with `model: "vmc/tutor-fast"`, using the client from `getAnthropic()`.
5. **Smart routes.** `grade_submission`, `make_quiz` and `chat.stream` call the model with `model: "vmc/tutor-smart"`.
6. **Router.** `chooseModel("small")` returns `MODELS.fast`. `chooseModel("code" | "grading" | "quiz")` returns `MODELS.smart`.
7. **Variant service.** `generateVariantForTask` requires `model` (the type no longer allows it to be omitted) and reads no env var. The `/api/variants` route passes `MODELS.fast`.
8. **No temperature.** No model call sends `temperature`. Haiku 5.5 and Sonnet 5.5 return a 400 for non-default sampling values (see Risks).
9. **Guard test against old code.** A test fails if any `.ts`, `.tsx` or `.js` file under `apps/web/app`, `apps/web/middleware.ts` or `packages/*/src` (tests excluded):
   - reads `ANTHROPIC_API_KEY`, `MODEL_FAST`, `MODEL_SMART` or `CLAUDE_MODEL`, or
   - contains `new Anthropic(` outside `app/lib/ai.ts`.
10. **Streaming.** `chat.stream` still emits SSE `token` events, then a `done` event, when the stream yields text.
11. **Checks.** `pnpm turbo run type-check test lint` passes.
12. **Preview, fast alias.** On the PR's Preview deployment, one `/api/variants` call succeeds (HTTP 200 with a `variant` object), and Gateway usage shows the request under `vmc/tutor-fast`.
13. **Preview, smart alias.** On the same Preview, one `make_quiz` call succeeds (HTTP 200 with a non-empty `quiz`), and Gateway usage shows it under `vmc/tutor-smart`.
14. **Switching without redeploy.**
    - After `vercel ai-gateway virtual-models update tutor-fast --model <other>`, a repeat `/api/variants` call on the same deployment, with no redeploy, is reported under the new underlying model.
    - The alias is then switched back, and `inspect` shows the original model.
15. **SDK upgrade.** `apps/web` depends on `@anthropic-ai/sdk@^1.16.0`, installed with `pnpm`. `pnpm turbo run type-check` passes for `apps/web` and `packages/services`.
16. **Effort on fast routes.** Every `vmc/tutor-fast` call sends `output_config: { effort: "low" }`. Smart calls send no `effort` and keep the model default.
17. **Structured variant output.** The `variants` model call sends `output_config.format` with a JSON schema (every object `additionalProperties: false`). The model returns `scaffold_overrides` as an array of `{ filename, content }`, which the service converts back to the filename-to-content map, so `/api/variants`' response shape is unchanged.
18. **Structured try-again output.** The `try-again` model call sends `output_config.format` with a schema of `title` and `starter` (`html`, `css`, `js`) only. The response always keeps the challenge's original `tests` and `objective`/`passCriteria`; non-empty starter files from the model replace the originals, empty ones keep them.

## Out of scope
- **Prompts.** Rewriting any prompt text.
- **Auth gaps.** Adding auth to `hint`, `try-again` or `tutor`, which have no session check in the handler today. Noted for a follow-up.
- **`ensureJapaneseOrThrow`.** The empty `catch {}` in `chat.stream` around this check predates this work and is not touched.
- **Env cleanup.** Removing env vars from the Vercel project. That is step 8 of the brief and runs only after you say go, one variable at a time.
- **Other AI SDKs.** Switching to the AI SDK (`ai` package) or any other client.

## Design
**New: `apps/web/app/lib/ai.ts`**
```ts
import Anthropic from "@anthropic-ai/sdk";
import { getVercelOidcToken } from "@vercel/oidc";

export const GATEWAY_BASE_URL = "https://ai-gateway.vercel.sh";
export const MODELS = { fast: "vmc/tutor-fast", smart: "vmc/tutor-smart" } as const;
export type ModelTier = keyof typeof MODELS;

/** A Gateway client for the current request. Call it per request: the OIDC token rotates in under an hour. */
export async function getAnthropic(): Promise<Anthropic> {
  const key = process.env.AI_GATEWAY_API_KEY;
  if (key) return new Anthropic({ baseURL: GATEWAY_BASE_URL, apiKey: key, authToken: null });
  return new Anthropic({ baseURL: GATEWAY_BASE_URL, apiKey: null, authToken: await getVercelOidcToken() });
}
```
- **Per-request client, not one shared client.** The brief asked for one module-level client using `process.env.VERCEL_OIDC_TOKEN`. Vercel's docs say that variable is set only at build time and by `vercel env pull`. At runtime the token arrives in the `x-vercel-oidc-token` request header and rotates in under an hour, so it must be read per request with `getVercelOidcToken()`. Building an `Anthropic` client is cheap: it opens no connection.
- **New dependency.** Adds `@vercel/oidc` to `apps/web` through `pnpm add`, not a hand-edited lockfile.
- **Bearer for OIDC, `x-api-key` for keys.** The Gateway's Anthropic page says OIDC tokens go in `Authorization: Bearer`, and that `Authorization` wins if both headers are sent. The SDK's `authToken` option sends `Authorization: Bearer`.

**Changed files:**
| File | Change |
|---|---|
| `app/lib/router.ts` | `chooseModel` returns `MODELS.fast` or `MODELS.smart`. Same signature, no env reads. |
| `app/api/v1/challenges/[slug]/hint/route.ts` | `await getAnthropic()` in the handler. `MODELS.fast`. Drop `temperature`. |
| `app/api/v1/challenges/[slug]/try-again/route.ts` | Same as `hint`. |
| `app/api/tutor/route.ts` | Same; replaces the hardcoded `claude-haiku-4-5-20251001`. |
| `app/api/variants/route.ts` | `getAnthropic()`, passes `model: MODELS.fast`. |
| `packages/services/src/variant.ts` | `model: string` becomes required. `CLAUDE_MODEL` and the retired fallback are removed. |
| `app/api/v1/tools/grade_submission/route.ts` | `getAnthropic()`, `MODELS.smart`. |
| `app/api/v1/tools/make_quiz/route.ts` | `getAnthropic()`, `MODELS.smart`. |
| `app/api/v1/chat.stream/route.ts` | `getAnthropic()` before the stream starts; model from `chooseModel("code")`. |
| `apps/web/.env.example` | Document `AI_GATEWAY_API_KEY`; remove the four old vars. Blocked by the `.env*` deny rule: I hand you the exact lines. |
| `README` / docs | Local-dev note: set `AI_GATEWAY_API_KEY`, or `vercel env pull` for an OIDC token. |

**Gateway configuration (outside the repo):**
| Alias | Primary model | Fallback (`--config '{"models":[...]}'`) |
|---|---|---|
| `tutor-fast` | `anthropic/claude-haiku-5.5` | `anthropic/claude-haiku-4.5` |
| `tutor-smart` | `anthropic/claude-sonnet-5.5` | `anthropic/claude-sonnet-5` |

All four ids were confirmed in the live Gateway catalog on 2026-12-03 with `list_ai_gateway_models`.

**CLAUDE.md boundaries that apply:**
- `app/lib/auth.ts` (LMS service-token check) is untouched.
- No `userId` is read from request bodies.
- The lockfile changes only through `pnpm`.

## Risks and unknowns
| Risk | How we'll check it |
|---|---|
| SDK `0.32.1` (2024) works against the Gateway's `/v1/messages` with `authToken` and a `vmc/` id | Slice 1 ships the module and one route, then makes a live call on a Preview before the other routes move. |
| SDK 1.x sends `anthropic-version: 2026-10-21`; the Gateway docs don't say whether they accept it | Slice 2 repeats the slice 1 Preview call after the bump, so the SDK is the only new variable. |
| SDK 0.x to 1.x breaking changes beyond `temperature` | Read the TypeScript section of https://platform.claude.com/docs/en/api/migration-2026-10-21 before the bump; `tsc` across `apps/web` and `packages/services`. |
| Haiku 5.5 and Sonnet 5.5 return a 400 on non-default `temperature` | AC 8 removes it. The Preview calls confirm. |
| Haiku 5.5 has thinking on by default. With `max_tokens: 350` (hint), thinking could crowd out the answer. | AC 16 sets `effort: "low"` on fast routes. Check `stop_reason` and response length on the Preview; if still truncated, raise `max_tokens` and log it. |
| `@vercel/oidc` reads the request context inside Next.js route handlers on Fluid compute | The Preview call in slice 1. |
| Smart-alias Preview calls need `X-LMS-Service-Token`, a secret I must not read | You run the `make_quiz` curl yourself with `! curl ...`, using your own shell variable. I give you the exact command. |
| No evals are configured (`commands.evals: []`, `docs/evals/baseline.md` is empty), but `workflow.md` requires evals for model changes | `eval-gate` will report "could not run". The Preview smoke checks are the only quality signal. Noted in the PR. |
| Gateway usage may report the underlying model rather than the `vmc/` id | Read `get_ai_gateway_usage` after the Preview calls, and record what it actually shows. |

## Test plan
| Criterion | Test file | What it asserts |
|---|---|---|
| 1, 2, 3 | `apps/web/app/lib/ai.test.ts` | Client `baseURL`, `apiKey` and `authToken` for the key path and the OIDC path (`@vercel/oidc` mocked); `ANTHROPIC_API_KEY` is ignored; a token error is rethrown; `MODELS` values. |
| 4, 8 | `apps/web/app/api/model-routing.test.ts` | Each fast route calls `messages.create` with `vmc/tutor-fast` and without `temperature` (`@/lib/ai` and Prisma mocked). |
| 5, 8 | same file | Each smart route calls with `vmc/tutor-smart` and without `temperature`. |
| 6 | `apps/web/app/lib/router.test.ts` | `chooseModel` mapping. |
| 7 | `apps/web/app/api/model-routing.test.ts` | `/api/variants` passes `model: "vmc/tutor-fast"` to the client. The required `model` is enforced by `tsc`. |
| 9 | `apps/web/app/lib/no-legacy-model-env.test.ts` | Scans source files and fails, naming the file, on any forbidden env read or a `new Anthropic(` outside `ai.ts`. |
| 10 | `apps/web/app/api/model-routing.test.ts` | `chat.stream` with a fake stream emits `token` and then `done` SSE events, with model `vmc/tutor-smart`. |
| 11 | n/a | `pnpm turbo run type-check test lint` output pasted into the PR. |
| 15 | n/a | `pnpm turbo run type-check` output; `apps/web/package.json` version. |
| 16 | `apps/web/app/api/model-routing.test.ts` | Fast calls include `output_config.effort === "low"`; smart calls have no `output_config`. |
| 12–14 | n/a (manual) | Commands and outputs recorded in the PR body. |

**Eval impact:** No evals are configured. The models move from the env-configured models (values unknown to me) to Haiku 5.5 and Sonnet 5.5. `eval-gate` is expected to report "could not run: no evals configured".

## Tasks
- [x] 1. **Spike plus shared module (riskiest first).**
  - Create the `tutor-fast` and `tutor-smart` virtual models with the CLI and check them with `inspect`.
  - Add `@vercel/oidc`, `app/lib/ai.ts` and `ai.test.ts`.
  - Move `/api/variants` and `variant.ts` onto it.
  - Push a draft PR and make one live `/api/variants` call on the Preview. (AC 1–3, 7, part of 4, 12)
- [x] 2. **SDK upgrade.** Bump `@anthropic-ai/sdk` to `^1.16.0` with `pnpm`, fix type errors, set `effort: "low"` on the `variants` call, and repeat the Preview call. (AC 15, part of 16)
- [x] 2b. **Structured output for variants.** JSON schema on the `variants` call, array-to-map conversion for `scaffold_overrides`, prompt text updated to match. Live Preview call. (AC 17)
- [x] 3. **Remaining fast routes.** `hint`, `try-again` and `tutor` move to `getAnthropic()` and `MODELS.fast`, drop `temperature`, and send `effort: "low"`. Route tests added. (AC 4, 8, 16)
- [x] 3b. **Structured output for try-again.** Schema of title and starter only, original tests kept, prompt updated to match. (AC 18)
- [x] 4. **Smart routes and router.** `router.ts`, `grade_submission`, `make_quiz` and `chat.stream` move over. Router, route and streaming tests added. (AC 5, 6, 10)
- [x] 5. **Guard test** for the old env vars and stray clients. (AC 9)
- [x] 6. **Full check and smart Preview call.** Full turbo run, then the smart Preview call that you run, then a Gateway usage check. (AC 11, 13)
- [x] 7. **Switching proof.** Switch `tutor-fast` to `anthropic/claude-haiku-4.5`, repeat the call, read usage, switch back. (AC 14)
- [x] 8. **Docs.** Local-dev docs and the `.env.example` lines (handed to you). Mark the PR ready for review. Env cleanup waits for your go.

## Decisions log
- 2026-12-03: Models are `anthropic/claude-haiku-5.5` (fast) and `anthropic/claude-sonnet-5.5` (smart), with fallbacks `anthropic/claude-haiku-4.5` and `anthropic/claude-sonnet-5`. They are the current Haiku and Sonnet in the Gateway catalog. Approved by Trevor.
- 2026-12-03: Auth uses a per-request `getAnthropic()` with `@vercel/oidc`, not one module-level client on `process.env.VERCEL_OIDC_TOKEN`. Vercel docs say the runtime token is in the `x-vercel-oidc-token` header and rotates in under an hour. `AI_GATEWAY_API_KEY` wins when set, which covers local dev. Approved by Trevor.
- 2026-12-03: Branch `ai-gateway-virtual-models` is cut from `origin/main`. The guardrails kit, PR #6, is already merged.
- 2026-12-03: Upgrade `@anthropic-ai/sdk` from `0.32.1` to `^1.16.0` in this PR, as its own slice after the spike. Reasons: 1.x sends API version `2026-10-21`, whose main breaking change (no `temperature`) we already make; it types `thinking` and `effort`, which Haiku 5.5 needs; it avoids touching every route twice. Approved by Trevor.
- 2026-12-03: Fast-route calls send `effort: "low"` to keep Haiku 5.5's default thinking from crowding out short answers. Model-settings change with no evals to run against (none configured).
- 2026-12-03: Plan approved; status set to active.
- 2026-12-03: AI Gateway's free tier serves no Anthropic model (`RestrictedModelsError`, `x-vercel-id kix1::iad1::kcx4v-1796259448576-8e8ac06d2e8c`). Trevor added a card, then stored an Anthropic key as a BYOK credential in the team's AI Gateway settings. The app still sends only the OIDC token and a `vmc/` id; no Anthropic key is read by app code.
- 2026-12-03: Slice 1 verified on Preview `dpl_BxMwD9TsYGBtKji9hT2Fz7Rxbr7p`. `vercel metrics` (by virtualModelSlug, aiModel, isByok, httpStatus, authMethod, last 2h) shows `tutor-fast` → `anthropic/claude-haiku-5.5`, `byok`, HTTP 200, `oidc`, 2 requests, 436 output tokens. The earlier free-tier refusal shows as `tutor-fast` → `anthropic/claude-haiku-4.5`, `not-byok`, 403, so the alias's fallback ran.
- 2026-12-03: Open defect found in slice 1: both 200 responses came back as the `theme: "original"` pass-through, meaning `generateVariantForTask` could not parse the model's reply as JSON even though the model returned ~218 output tokens per call. Root cause not yet confirmed; to be handled with `/debug` before or within slice 2.
- 2026-12-03: `get_ai_gateway_usage` (MCP) returns 403 for this team; usage is read with `vercel metrics ... --data` instead.
- 2026-12-03: Debug (`d565f45`): `variant.ts` read only `content[0]`, which on Haiku 5.5 is always an empty thinking block, so every reply fell back to the original task. It now reads all text blocks and logs a warning on a `max_tokens` stop instead of parsing truncated JSON.
- 2026-12-03: Slice 2 (`e2fc3cc`): SDK 0.32.1 to 1.16.0. The 1.x types have no `temperature`, so removing it from `hint`, `try-again` and `tutor` moved from slice 3 into slice 2 to keep the build green.
- 2026-12-03: Variant generation `max_tokens` raised from 700 to 4000. With effort `low`, complete live replies measured 785-846 output tokens (230-417 thinking); 700 truncated every one. `max_tokens` is a ceiling, not spend. Model-settings change; no evals configured.
- 2026-12-03: Preview `dpl_AJif1Sbu93gWSqjwFiqAv4kbcFXS` on SDK 1.16: two `/api/variants` calls returned 200; one produced a real variant ("Deep-Space Mission Logbook"), one fell back to `original` with no `max_tokens` warning in the runtime logs, i.e. a JSON parse failure. Code fences were seen in 1 of 4 earlier live replies. Proposed fix: structured outputs (`output_config.format`) for the JSON routes, pending a check that the Gateway supports it.
- 2026-12-03: Added slice 2b (AC 17) after a Preview reply failed `JSON.parse` without a `max_tokens` stop. Scratch check: `output_config.format` through AI Gateway on `vmc/tutor-fast` returned clean, schema-shaped JSON 3 of 3 times (676-821 tokens, `end_turn`). `try-again` stays on plain JSON for now: its `tests` field is free-form and can't be described with `additionalProperties: false`.
- 2026-12-03: Slice 2b (`7178a93`) verified on Preview `dpl_3U1DsvtxEjrQNTCjPppbEgAQeCy9`: 3 of 3 `/api/variants` calls (html-001 twice, css-001) returned real variants with `scaffold_overrides` as a filename map, 2.7-3.8 s each; no warnings or errors in runtime logs. With the schema, replies came back without a thinking block (`thinking_tokens` 0 in local runs).
- 2026-12-03: Gateway metrics attribute all of this project's OIDC traffic, Preview included, to `environment: production` with an empty `deploymentId` (the 403 row came from a Preview-only call). The metrics can't separate Preview from local scratch calls; per-call evidence comes from the response and `x-vercel-id` instead.
- 2026-12-03: Slice 3 (`a05b9ac`): `hint`, `try-again` and `tutor` use `getAnthropic()`, `MODELS.fast` and effort `low`. `max_tokens` from live measurements at effort low (3 runs each, cap lifted): hint 299-320 output tokens (350 -> 1000), try-again 773-1193 with up to 594 thinking (700 -> 3000; 700 truncated every reply), tutor 291-399 (4096 kept). No Preview call for these: they need a signed-in app session and seeded challenges; AC 12-13 cover the Preview checks.
- 2026-12-03: (Resolved by slice 3b) `try-again` replies were wrapped in ```json fences 3 of 3 times, so `JSON.parse` fails and the route returns the original challenge unchanged. Its `tests` field is free-form ("array of test definitions interpreted by /api/eval"), so a strict schema can't describe it as-is. Decision needed from Trevor.
- 2026-12-03: Trevor chose option 1 for `try-again`: the model rewrites only the title and starter files under a strict schema; the original `tests` are always kept. Matches `variant.ts`'s "tests remain untouched" design and protects `/api/eval` from model-written tests in an unknown format. Behaviour change: `try-again` no longer generates new tests (in practice none were getting through, since every Haiku 5.5 reply failed `JSON.parse`). Prompt change; no evals configured.
- 2026-12-03: Slice 3b (`6af5cbe`): live check with the new prompt and schema, 3 of 3 replies parsed (`end_turn`, 224-240 output tokens, no thinking). Replies are far smaller now that tests aren't rewritten; `max_tokens` 3000 is kept as a ceiling. The `catch {}` around `JSON.parse` now logs a warning (workflow rule: no swallowed errors).
- 2026-12-03: Slice 4 (`797ba79`): `chooseModel` returns `MODELS.fast`/`MODELS.smart`; `grade_submission`, `make_quiz` and `chat.stream` use `getAnthropic()` on `vmc/tutor-smart`, default effort (AC 16 unchanged). `max_tokens` from live measurements on Sonnet 5.5 at default effort (3 runs each, cap lifted; every reply opened with a thinking block): grade 758-896 output tokens (800 -> 2000; 800 cut off 2 of 3), quiz 1304-1622 with up to 848 thinking (800 -> 3500), chat 1414-1525 (1024 -> 3200). Latency at default effort: 8.5-20 s per call. Both tools already read only text blocks, so the thinking block needed no parsing change.
- 2026-12-03: Slice 5 (`1856116`): `app/lib/no-legacy-model-config.test.ts` matches env *reads* (`process.env.X` / `process.env["X"]`), not mentions, so `ai.ts`'s comment about `ANTHROPIC_API_KEY` is allowed. Red step: three planted violations, all named by the failing guard, then removed. Full `pnpm turbo run type-check test lint`: 6/6 tasks, 49 tests pass. Outside AC 9's scope: `scripts/enhance-tasks-with-ai.ts` (repo-root one-off script) still reads an old var; left for Trevor to decide.
- 2026-12-03: Slice 6. `TUTOR_SERVICE_TOKENS` was not set in any environment, so every `/api/v1/tools/*` and `chat.stream` call was rejected regardless of token. Trevor added it to Preview only (value never handled by Claude); Preview redeployed as `dpl_4dGajrJzR991hkMqVRnnouedZaXv` (`factory-target-h6dr5o40p-…`). Trevor's `make_quiz` call from the signed-in Preview: HTTP 200 in 9.5 s with a Japanese quiz, `x-vercel-id` `kix1::iad1::8dxl6-1796267428275-c360e64f89fc`. Gateway metrics, last 15 min (the only Gateway request in the window): `tutor-smart` -> `anthropic/claude-sonnet-5.5`, BYOK, 200, `authMethod: oidc`, 504 output tokens. No warnings or errors in the deployment's runtime logs. Full turbo run from slice 5 stands (no source change since).
- 2026-12-03: Found while checking, not fixed here (pre-existing on `main`): `verifyServiceToken` throws, and `make_quiz` doesn't catch it, so a bad token returns 500 with an empty body instead of 401 (runtime log `tsc7n-1796266655500-f7f22880e76d`). Follow-up PR. Production has no `TUTOR_SERVICE_TOKENS` either, so the LMS routes reject all calls there today.
- 2026-12-03: Slice 7 (no code change, no redeploy, Preview `dpl_4dGajrJzR991hkMqVRnnouedZaXv` throughout). Before: `tutor-fast` primary `anthropic/claude-haiku-5.5`, fallback `anthropic/claude-haiku-4.5`. 03:13:19Z `virtual-models update tutor-fast --model anthropic/claude-haiku-4.5`. About 1 min later, two `/api/variants` calls (html-001, css-001) returned 200 with real variants in 18.7 s and 10.0 s (`x-vercel-id` `…pdz25-1796267664806-772848214f4d`, `…pdz25-1796267683537-11bec7c17e80`); Gateway metrics: `tutor-fast` -> `anthropic/claude-haiku-4.5`, n=2, BYOK, 200, OIDC, no Haiku 5.5 rows. 03:15:55Z switched back; `inspect` shows primary `anthropic/claude-haiku-5.5`, fallback `anthropic/claude-haiku-4.5` (identical to before). Call at 03:16:37Z: 200 in 3.5 s (`…qqf7m-1796267793710-e61ae5cb6c49`); metrics since 03:16: `tutor-fast` -> `anthropic/claude-haiku-5.5`, n=1. The switch took effect in about a minute.
- 2026-12-03: Env cleanup (Trevor's go). `vercel env ls` for production, preview and development (names only): none of `ANTHROPIC_API_KEY`, `MODEL_FAST`, `MODEL_SMART`, `CLAUDE_MODEL` exists in any environment, so no `vercel env rm` was run. The Preview checks in slices 6 and 7 succeeded without them.
- 2026-12-03: Slice 8 docs (`835f6d7`): new `docs/AI_GATEWAY.md`; README and `docs/SETUP.md` no longer mention the old vars; deployment docs carry a superseded banner, and their "add ANTHROPIC_API_KEY" checklist items now say no model env var is needed. Local OIDC verified against `@vercel/oidc` 5.0.0's `findRootDir`, which walks up from `cwd` to the first `.vercel`, so `pnpm dev` in `apps/web` finds the repo-root link. `apps/web/.env.example` has Trevor's own uncommitted edits; Claude can't read or write it (deny rule) and handed over the lines instead.
- 2026-12-03: Slice 8 done. Trevor committed his `apps/web/.env.example` edit as `5c50087` (1 line changed; Claude didn't read the file, per the deny rule). Trevor asked whether BYOK removes the need for `AI_GATEWAY_API_KEY`: BYOK is Gateway -> Anthropic, the key/OIDC is app -> Gateway; OIDC covers Vercel and linked local dev, so the key stays optional and documented only. PR checks pass on `5c50087`; PR marked ready for review. Merge is Trevor's.
- 2026-12-09: Status set to `done`. Every task is ticked and the work merged as #7 (`6b10c10`). The two follow-ups noted above are closed on `main`: the service-token 500 and the missing session checks on `hint`, `try-again` and `tutor` were fixed by #10 (`1032451`, plan `2026-12-07-ai-route-auth.md`). The `scripts/enhance-tasks-with-ai.ts` question was settled by #12 (`71f0666`), which moved the last script onto the Gateway client.
