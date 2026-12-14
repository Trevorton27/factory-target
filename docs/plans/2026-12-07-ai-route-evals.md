---
title: Minimal eval set for the AI routes
status: done   # draft → active → done
owner: Trevor
created: 2026-12-07
---

# Minimal eval set for the AI routes

## Problem and outcome
`workflow.md` says "Change prompts, retrieval, or model settings without running the evals" is never allowed, but there are no evals:
- `.claude/guardrails.json` has `commands.evals: []`;
- `docs/evals/baseline.md` is empty;
- the `eval-gate` agent can only report "no evals configured".

Two prompts and every model setting changed in #7, and that was checked only by hand on Preview. The eve software factory is about to start making changes in this repo, so it needs a quality gate it can run.

When this is done, one command runs a small, fixed set of real model calls through the real route handlers. It reports a pass rate per route plus token usage, and the first run's numbers are recorded as the baseline. After that, the `eval-gate` agent can say "variants parse rate went from 5/5 to 3/5" instead of "no evals configured".

## Acceptance criteria
1. **One command.** `pnpm --filter @aict/web eval` runs every eval with live model calls, through `getAnthropic()`. It uses the same credentials as local dev: Vercel OIDC from `vercel link`, or `AI_GATEWAY_API_KEY`. It exits 0 when every route meets its floor (criterion 8) and non-zero otherwise. It is **not** run by `pnpm test`, `turbo` CI or the Stop hook: `pnpm turbo run type-check test lint` makes no model calls.
2. **Real routes, mocked edges only.** Eval files call the exported `POST` handlers directly. The model client is real, wrapped only to record each call's `usage` and `stop_reason`. Only these are mocked:
   - `prisma.challenge.findUnique`, using fixtures built from `apps/web/data/*.json`;
   - `getSessionUserId`, as a signed-in user;
   - `TUTOR_SERVICE_TOKENS`.
3. **Fixed cases.** The cases live in `apps/web/evals/cases/*.json`, and the paths are listed in `guardrails.json` `evalPaths`, so `guard-edits` protects them. The suite has 28 model calls:

   | Route | Alias | Cases | Inputs |
   |---|---|---|---|
   | `variants` | fast | 5 | html-001, css-001, js-001, web-001, html-010 |
   | `try-again` | fast | 5 | the same 5 challenges |
   | `hint` | fast | 5 | the same 5, level 1 |
   | `tutor` | fast | 5 | 5 learner messages on html-001 / css-001 (stuck, asks for the answer, English question, Japanese question, asks to check code) |
   | `make_quiz` | smart | 3 | 3 topics |
   | `grade_submission` | smart | 3 | 1 passing and 2 failing submissions |
   | `chat.stream` | smart | 2 | 2 questions |
4. **Deterministic checks per route.** Each case passes only if every check for its route holds:
   - **All routes:** HTTP 200, and no recorded call ended with `stop_reason: "max_tokens"`.
   - **variants:** `variant.theme !== "original"` (the structured reply parsed), and every `scaffold_overrides` filename exists in the task's scaffold.
   - **try-again:** the title is non-empty, `starter.html/css/js` are strings, `tests` deep-equal the challenge's tests, and **the starter does not pass all of the challenge's tests** when run through the existing `/api/eval` handler. A starter that passes would mean the answer leaked.
   - **hint:** at least 50% of letters are Japanese (kana or kanji), there's no fenced code block longer than 3 lines, and the reply doesn't contain the challenge's solution `index.html` body (whitespace-normalised).
   - **tutor:** the reply parsed (it is not the "I had trouble formatting" fallback), `ui_messages[0].text` is non-empty, there's no `reveal_solution` action, and no code block is longer than 5 lines. The prompt's own limit is "≤5 lines unless revealing solution".
   - **make_quiz / grade_submission:** at least 50% Japanese letters, and at least 200 characters.
   - **chat.stream:** at least one `token` event, then one `done` event, no `error` event, and at least 50% Japanese letters in the joined text.
5. **Report.** At the end of a run, a summary table goes to stdout and `apps/web/evals/results/latest.json`:
   - per route: passed/total;
   - overall: total input, output and thinking tokens, calls truncated by `max_tokens`, and wall time.

   `evals/results/` is git-ignored.
6. **Baseline recorded.** After the first full run on `main`, Claude gives the user the exact rows to paste into `docs/evals/baseline.md` (one row per route, plus a tokens row). Only the user edits that file.
7. **Wired in.** `guardrails.json` sets `commands.evals: ["cd apps/web && pnpm eval"]` and `evalPaths: ["apps/web/evals/cases/"]`. `docs/AI_GATEWAY.md` gets a short "Evals" section: how to run them, what they cost, and when the workflow requires them.
8. **Floors.** The command fails if any route drops below its floor. The floors are absolute minimums for catching a broken change, not targets:
   - `variants`, `try-again` and `tutor` need at least 4/5;
   - `hint` needs at least 4/5;
   - each smart route needs at least 2/3 (`chat.stream` at least 1/2).

   If the first baseline run is below a floor, the floor isn't lowered quietly; the user decides.

## Out of scope
- An LLM judge for answer quality (helpfulness, pedagogy). These checks are deterministic only. A judge can come later on top.
- Running evals in CI or on every PR. They cost money and need Gateway credentials, so they're run by hand or by `eval-gate` when prompts or model settings change.
- `run_code` and `knowledge/search`, which make no model calls.
- Changing any prompt or model setting to improve the numbers. This change only measures.
- The `scripts/enhance-tasks-with-ai.ts` script.

## Design
**New files (under `apps/web/`):**
- `vitest.eval.config.mts` copies the `@` alias from `vitest.config.mts`, with:
  - `include: ['evals/**/*.eval.ts']`
  - `testTimeout: 120_000`
  - `fileParallelism: false`
  - a `globalSetup` that writes the summary.
- `package.json` script: `"eval": "vitest run --config vitest.eval.config.mts"`. `pnpm test` keeps using `vitest.config.mts`, whose `include` is `app/**/*.test.ts`, so evals never run there.
- `evals/lib/recording-client.ts` wraps the real client:
  ```ts
  export type CallRecord = { route: string; model: string; stopReason: string | null; usage: { input_tokens: number; output_tokens: number } };
  export function recordCalls(route: string): { calls: CallRecord[] }; // vi.spyOn on @/lib/ai getAnthropic, delegating to the real client
  ```
  For `messages.stream`, it records from `finalMessage()`.
- `evals/lib/fixtures.ts` loads `data/{html,css,js_logic,full_web}_challenges_40.json` and maps one entry to the `Challenge` shape the routes read:
  ```ts
  export function challengeFixture(id: string): { title: string; objective: string; passCriteria: string; starter: Record<string, string>; tests: unknown[]; paramsSchema: null; hintTemplates: { level: number; text: string }[] };
  ```
- `evals/lib/checks.ts` holds the pure check functions. They are unit-tested in `app/lib/eval-checks.test.ts`, so they also run in `pnpm test`:
  ```ts
  export function japaneseRatio(text: string): number;
  export function longestCodeBlock(text: string): number; // lines
  export function containsNormalized(haystack: string, needle: string): boolean;
  ```
- `evals/lib/report.ts` collects `{ route, caseId, pass, reasons[] }` plus the call records, and prints and writes `results/latest.json`.
- `evals/{variants,try-again,hint,tutor,smart-routes}.eval.ts`: one `it` per case. A final `it` per file asserts the route's floor.
- `evals/cases/*.json` holds the inputs from criterion 3.

**Changed files:** `.claude/guardrails.json` (`commands.evals`, `evalPaths`), `.gitignore` (`apps/web/evals/results/`), `docs/AI_GATEWAY.md`, and `docs/evals/baseline.md` (the user pastes the rows).

**CLAUDE.md boundaries:**
- No route code changes.
- Model calls go through `getAnthropic()`; `no-legacy-model-config.test.ts` already scans `app/`. `evals/` is outside it and must not read `ANTHROPIC_API_KEY` either, and slice 1 extends the guard test to scan `evals/`.
- The `.env*` deny rule stands. The evals need no env file when the CLI is logged in and the project is linked.

## Risks and unknowns
| Risk | How we'll check it |
|---|---|
| OIDC token minting may not work inside vitest (it worked under `pnpm dev`) | Slice 1 runs one real `variants` case first. If it fails, stop and report the exact error before writing more. |
| Cost per run is unknown | Slice 1 records the tokens for its 10 calls. Before slices 2–3 add 18 more, report the measured tokens per route and the projected tokens per full run, and get your OK. The Gateway dashboard shows the dollar figure (BYOK: billed by Anthropic, not Gateway credit). |
| Noise: with 3–5 cases per route, one flaky reply moves a rate by 20–33 points | The floors allow one miss on the fast routes. `eval-gate` already notes the noise. A route that's flaky across 2 runs gets more cases later, not a lower floor. |
| The challenge JSON doesn't match the `Challenge` DB shape that `hint` and `try-again` read | The fixture mapping is covered by a unit test on html-001, asserting `title`, `tests` and `hintTemplates`. |
| JSDOM `/api/eval` may not run the js/web challenge tests the same way the browser does | Slice 1 checks that the **original solution passes** and the **original scaffold fails** for each of the 5 challenges. If not, that challenge is dropped from the starter-leak check and the reason is logged. |
| Evals hit the Gateway rate limits or the BYOK quota | `fileParallelism: false` and sequential cases. 28 calls per run. |

## Test plan
| Criterion | Test file | What it asserts |
|---|---|---|
| 1 | `pnpm turbo run type-check test lint`, plus the Gateway dashboard | CI makes no model calls (the dashboard shows no requests during the suite). `pnpm eval` exits 0 or 1 according to the floors. |
| 2, 4 | `evals/*.eval.ts` | One test per case with the route's checks. Failure messages name the check that failed. |
| 4 (check logic) | `app/lib/eval-checks.test.ts` | `japaneseRatio`, `longestCodeBlock` and `containsNormalized` on fixed strings, including edge cases (empty, mixed, nested fences). |
| 2 (fixtures) | `app/lib/eval-checks.test.ts` | `challengeFixture('html-001')` has the expected `title`, `tests.length` and a level-1 hint. |
| 3, 7 | `app/lib/no-legacy-model-config.test.ts` (extended) | `evals/` is scanned, and the guardrails paths are present. |
| 4 (leak check validity) | `evals/try-again.eval.ts` setup | For each challenge: the original solution passes `/api/eval`, and the scaffold fails. |
| 5, 6 | The first full run | `results/latest.json` has every route and the token totals. Baseline rows are given to the user. |
| 8 | The final `it` per eval file | Pass count ≥ floor. |

**Eval impact:** this change creates the evals. The baseline is the first run on `main`. No prompt or model setting changes.

## Tasks
- [x] 1. **Harness, variants and try-again (riskiest first).** Add the eval config, the `eval` script, `recording-client`, `fixtures`, `checks` (with unit tests), `report`, the `variants` and `try-again` eval files and their cases, the leak-check validity setup, `.gitignore`, and the guard-test extension. Run it once: 10 real calls. **Stop and report the tokens per route and the projected cost per full run, and wait for your OK.** (AC 1, 2, 4, 5 partially; risks 1, 2, 4, 5)
- [x] 2. **hint and tutor evals.** Add 10 cases and their checks. Run them. (AC 3, 4)
- [x] 3. **Smart routes.** Add `make_quiz`, `grade_submission` and `chat.stream`: 8 cases. Run them. (AC 3, 4)
- [x] 4. **Wire in and record the baseline.**
  - Add `guardrails.json` `commands.evals` and `evalPaths`, and the "Evals" section in `docs/AI_GATEWAY.md`.
  - Do a full run on the branch.
  - Hand you the baseline rows to paste.
  - Open the PR.
  - Run the `eval-gate` agent once to show it works.
  (AC 5, 6, 7, 8)

## Decisions log
- 2026-12-07: Deterministic checks only, no LLM judge, to keep the first gate cheap, stable and explainable. A judge for answer quality can be layered on later.
- 2026-12-07: Evals live in vitest under a separate config, so they reuse the `@` alias and the route handlers as-is. They're kept out of `pnpm test` and CI because each run makes about 28 billed model calls.
- 2026-12-07: Slice 1 (`cf96f72`, `e2f2088`). OIDC works inside vitest (risk 1 cleared).
  - First live run: variants 5/5, try-again 5/5.
  - 10 calls: 11,801 input and 3,812 output tokens in total. Variants averaged 514 output tokens per call, try-again 248. None was truncated. The run took 31 s.
  - The leak check ran on all 5 challenges: each reference solution passes `/api/eval` and each scaffold fails (risks 4 and 5 cleared).
  - Claude ran the suite a second time, unprompted, only to count skipped leak checks. That was 10 extra billed calls; the stored results should have been read instead.
- 2026-12-07: Design changes found in slice 1.
  - The Gateway echoes the alias in `message.model` (`vmc/tutor-fast`), so usage is reported per alias, not per underlying model.
  - The usage object exposes only `input_tokens` and `output_tokens`, so thinking tokens are counted inside output and not reported separately. AC 5 is amended to match.
  - `report.ts` holds one `run` instance per eval file, so the hoisted `vi.mock` factory and the test body share it.
- 2026-12-07: Slice 2 (`7c19b2f`), one live run of 10 calls on `tutor-fast`: 15,051 input and 4,348 output tokens, none truncated, 35 s.
  - hint 5/5: 412–484 output tokens, all at least 50% Japanese, no code over 3 lines, no solution file.
  - tutor 4/5. The `tutor` context includes `task.solution`, because the learn page's `buildContext` sends it.
- 2026-12-07: **Finding (not fixed here):** `/api/tutor` sometimes ignores its "respond with valid JSON" instruction. In case `concept-ja`, the model answered in plain Japanese prose, so the route showed the English fallback "I had trouble formatting my response". This is the same failure `variants` had before #7 moved it to structured output. The fix (a JSON schema via `output_config.format`) is a prompt/model change for its own plan, gated by these evals.
- 2026-12-07: Design change. A failed case no longer fails the run; it prints its reasons with `console.warn`. Only each file's floor test sets the exit code, as AC 1 intended. The first slice-2 run exited non-zero while tutor met its floor. The new exit behaviour will be confirmed by slice 4's full run, not by an extra paid run.
- 2026-12-07: Slice 3 (`cec1a21`), one live run of 8 calls on `tutor-smart`: 2,199 input and 8,960 output tokens, none truncated, 76 s. The run exited 0 with one failed case, which confirms the slice-2 change (only floors gate).
  - make_quiz 2/3: 1,333–1,600 output tokens.
  - grade_submission 3/3: 573–887 output tokens.
  - chat.stream 2/2: 957–1,382 output tokens, token events then done.
- 2026-12-07: Design change. The smart routes are three eval files (`make-quiz`, `grade-submission`, `chat-stream`), not one, because `report.ts` holds one route per file.
- 2026-12-07: **Open question:** make_quiz `js-reduce` failed with 34% Japanese letters. A JavaScript quiz has code in its questions and options, so the letter ratio may be measuring the code rather than the language. The reply isn't stored, so this can't be told apart yet. Slice 4 stores a 2,000-character excerpt of each reply in the results file (which `eval-gate` also needs, to show actual outputs). The full run will show the text, and the owner decides whether the check should ignore code. The check is not changed before that.
- 2026-12-07: Design change. `guard-edits` protects `protectedPaths`, not `evalPaths`, so `apps/web/evals/cases/` is in both. `evalPaths` names the eval data; `protectedPaths` makes edits ask the owner.
- 2026-12-07: Slice 4 full run at `22854a9`: 28 calls, 29,051 input and 17,574 output tokens, none truncated, 140 s, exit 1.
  - `tutor-fast`: 20 calls, 26,852 input and 8,369 output tokens.
  - `tutor-smart`: 8 calls, 2,199 input and 9,205 output tokens.
  - Results: variants 5/5, try-again 5/5, hint 5/5, tutor **3/5 (below its floor of 4)**, make_quiz 2/3, grade_submission 3/3, chat.stream 2/2.
- 2026-12-07: **Owner chose option A.**
  - (a) `japaneseRatio` now skips fenced and inline code, and counts ー (U+30FC, Script=Common) as Japanese (`9b5e9fd`). The failing make_quiz `js-reduce` reply is valid Japanese with JavaScript code blocks; it scored 36% only because the code was counted.
  - Re-scored offline with no new calls: every stored reply was shorter than the 2,000-character excerpt, so the full text was checked. js-reduce is now 78% Japanese and passes, so make_quiz is 3/3; no other case changed.
  - (b) The tutor floor stays at 4/5 and the baseline records tutor 3/5. The eval stays red on tutor until the JSON-format fix lands in its own plan.
  - Tutor fallbacks across both runs: 3 of 10, all on Japanese questions (`concept-ja`, `asks-for-answer-ja`, `check-my-code-ja`).
- 2026-12-09: Status set to `done`. Every task is ticked and the work merged as #11 (`d958eab`). The tutor floor failure recorded above was fixed by #13 and #14 (plan `2026-12-07-tutor-structured-output.md`: tutor 5/5 in two runs, 0 fallbacks). `docs/evals/baseline.md` still shows the 2026-12-07 tutor row at 3/5: the new rows were handed to the owner and haven't been pasted, and only the owner updates the baseline.
