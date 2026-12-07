---
title: Structured output for the tutor route
status: done   # draft → active → done
owner: Trevor
created: 2026-12-07
---

# Structured output for the tutor route

## Problem and outcome
`/api/tutor` (`apps/web/app/api/tutor/route.ts`) asks the model for JSON in prose ("You MUST respond with valid JSON matching this schema"). It then parses the reply with a regex plus `JSON.parse`. When the model answers in plain text instead, the route returns its English fallback, "I had trouble formatting my response…", and the learner's question goes unanswered.

The eval set (#11) measured this at **3 of 10 cases across two runs, all of them Japanese questions**. `tutor` is **3/5 in the baseline, below its floor of 4**, so every eval run (including the factory's) fails until this is fixed. `variants` had the same failure until #7 moved it to structured output.

When this is done, the model is constrained to a JSON schema through `output_config.format`, so the reply always parses. The chat panel gets the same response shape as today, and the tutor eval is back at or above its floor.

## Acceptance criteria
1. **Schema sent.** `/api/tutor` calls the model with `output_config: { effort: "low", format: { type: "json_schema", schema: TUTOR_SCHEMA } }`. Every object in `TUTOR_SCHEMA` has `additionalProperties: false` and lists all of its properties in `required`, and the schema uses only supported keywords (`type`, `enum`, `const`, `anyOf`, `properties`, `items`, `required`, `additionalProperties`).
2. **Same response shape.** Given a model reply that matches the schema, the route returns `{ ui_messages, hint?, actions? }` as `TutorResponse` in `packages/services/src/orchestrator.ts` defines it:
   - `write_files` comes back from the model as an array of `{ path, content }` and is returned as the `files: Record<string, string>` map that `runActions` → `host.writeFiles` expects;
   - `hint: null` is omitted;
   - every other action passes through unchanged.
   `isTutorResponse(result)` is `true`.
3. **Text blocks only.** If the reply contains thinking blocks before the text, only the `text` blocks are parsed.
4. **Unparseable reply.** If the text still doesn't parse (for example a refusal, or `stop_reason: "max_tokens"`), the route returns the existing fallback message, unchanged for the UI, and logs `console.warn` with `stop_reason`. That matches the pattern `try-again` uses. Errors are not swallowed silently.
5. **Prompt matches the schema.** `MASTER_PROMPT`'s response-format section and its examples describe `write_files` as an array of `{ path, content }`, and every action and hint field as the schema has it. The prompt and the schema don't contradict each other.
6. **Eval: tutor fixed.** Two `tutor` eval runs (10 cases) have **0 fallbacks**, and each run is at least 4/5. 5/5 is the target; anything below the floor fails this criterion.
7. **Eval: no regressions elsewhere.** One full eval run (28 calls), compared with `docs/evals/baseline.md` by the `eval-gate` agent, shows no route below its floor, and no route other than `tutor` drops by more than one case from its baseline. You get the new baseline rows; Claude pastes them only if you ask.
8. **Optional, its own slice:** an eval check that flags characters from scripts other than Japanese or Latin, such as Hangul (for example 「に스タイル」 in the baseline's `css-color` quiz). It's added to every route that checks for Japanese. It runs on the stored replies offline (no new calls), and you decide whether to keep it, since it will lower `make_quiz` in the current baseline.

## Out of scope
- Changing what the tutor says or its teaching behaviour, beyond describing the schema accurately (AC 5).
- `ChatPanel.tsx`, `orchestrator.ts` and the `Action` union. The route adapts to them, not the other way round.
- Replying in the learner's language: the English fallback stays as it is. A Japanese fallback is a copy change for another time.
- Other routes' prompts, and `max_tokens` (4096 stays unless a reply is cut off in the eval runs).
- Model or alias changes.

## Design
**`apps/web/app/api/tutor/schema.ts`** (new): the schema and the conversion, kept out of the route so they can be unit-tested.
```ts
export const TUTOR_SCHEMA: Record<string, unknown>;
// { ui_messages: [{ type: "assistant", text }], hint: { level: 1|2|3, concept_tag: string|null } | null, actions: Action[] }
// actions items: anyOf of one object per Action variant, each with `type: { const: ... }`:
//   load_task{task_id} | open_path{path} | write_files{files: [{path, content}]} | run | run_tests
//   | update_mastery{concept_tags: string[], result: "pass"|"fail"} | pick_next_task{strategy} | reveal_solution{confirm: true}
export type ModelTutorReply; // the schema's shape (write_files.files as an array, hint nullable)
export function toTutorResponse(reply: ModelTutorReply): TutorResponse; // array → map, drops null hint
```
`TutorResponse` and `Action` are imported from `@aict/services` (`orchestrator.ts`), which `apps/web` already depends on.

**`apps/web/app/api/tutor/route.ts`:**
- Add `format` to `output_config`.
- Join the `text` blocks (not just the first block, which may be thinking) and `JSON.parse` them. Drop the ```` ```json ```` regex, which structured output makes unnecessary.
- Return `toTutorResponse(parsed)`.
- On a parse failure, `console.warn` with `stop_reason`, then the unchanged fallback.
- Update `MASTER_PROMPT`'s format section and its 3 examples (AC 5).

**Tests:**
- `apps/web/app/api/tutor/schema.test.ts` (new) covers AC 1 and 2.
- `apps/web/app/api/model-routing.test.ts`, tutor cases, covers AC 1 (body sent), 3 and 4. The model client stays mocked there, as it is today.

**CLAUDE.md and workflow rules that apply:**
- The route keeps `getSessionUserId` (from #10).
- Model settings change, so the evals run (AC 6 and 7).
- No `any` is added: the schema types are explicit.

## Risks and unknowns
| Risk | How we'll check it |
|---|---|
| A large `anyOf` (8 action variants) is rejected, or compiles slowly through the Gateway | Slice 1's first live tutor call shows it: 200, a parsed reply, and the latency against the baseline's 2.7–4.0 s. Expect a one-time compile on the first request. A 400 stops the slice and gets reported. |
| The Haiku 4.5 fallback behaves differently | It's a supported structured-output model per the API reference. If the Gateway falls back during the eval, `vmc/` reports the alias only, so the check is "0 fallback replies", whichever model served the call. |
| Forced JSON adds output tokens or loses quality (shorter or stiffer replies) | Compare output tokens with the baseline (tutor 283–574). Read the stored reply excerpts in the eval results. |
| The thinking-then-text order trips the parser | AC 3 unit test with a thinking block first. |
| The UI does something with `hint.concept_tag` or an empty `actions` that the new shape changes | `ChatPanel` reads only `hint.level`, and `runActions` treats `actions ?? []`. AC 2 asserts `isTutorResponse`. |

## Test plan
| Criterion | Test file | What it asserts |
|---|---|---|
| 1 | `app/api/tutor/schema.test.ts` | It walks `TUTOR_SCHEMA`: every object has `additionalProperties: false` and `required` equals its property keys, and only supported keywords appear. |
| 1 | `app/api/model-routing.test.ts` | The tutor request body has `output_config.format.type === "json_schema"` and `schema === TUTOR_SCHEMA`, `effort: "low"` and `model: "vmc/tutor-fast"`. |
| 2 | `app/api/tutor/schema.test.ts` | `toTutorResponse` turns a `write_files` array into a map, drops a null hint, passes other actions through, and `isTutorResponse` is true. |
| 2, 3 | `app/api/model-routing.test.ts` | A mocked reply of a thinking block, then a schema-valid text block, gives a 200 with `actions[0].files` as a map. |
| 4 | `app/api/model-routing.test.ts` | Prose text with `stop_reason: "max_tokens"` gives the fallback message, and `console.warn` is called with `max_tokens`. |
| 5 | `app/api/tutor/schema.test.ts` | `MASTER_PROMPT` (exported) mentions `"path"` and `"content"` for `write_files` and no longer shows `{"path": "code"}`. |
| 6 | `evals/tutor.eval.ts` (unchanged) | Two runs, with fallback count and pass count. |
| 7 | Full `pnpm eval` plus the `eval-gate` agent | Per-route comparison with the baseline. |
| 8 | `app/lib/eval-checks.test.ts` | `foreignScriptChars` finds 스 in 「に스タイル」, and none in Japanese, Latin, digits or code. |

**Eval impact:** `tutor` should rise from 3/5 to 5/5. Every other route should stay within one case of its baseline. Output tokens for `tutor` are watched for growth.

**Model calls (billed):**
- Slice 1: 5 (one `tutor` eval run).
- Slice 2: 5 + 28 (a second `tutor` run, then the full run, which `eval-gate` reuses).

Slice 3 makes no calls. Each run is announced before it starts.

## Tasks
- [x] 1. **Schema, route and prompt (riskiest first).**
  - Add `schema.ts` and its tests.
  - Route: `format`, text-only parse, the conversion, and `warn` on a failed parse. Add the routing tests.
  - Prompt format section and examples.
  - Run the `tutor` eval once (5 calls), then **stop and report** the pass count, fallbacks, tokens and latency.
  (AC 1–5; risks 1, 3, 4)
- [x] 2. **Confirm and re-baseline.**
  - A second `tutor` run (5 calls).
  - A full eval run (28 calls), compared with the baseline by `eval-gate` using the stored results.
  - Hand over the new baseline rows.
  - Open the PR.
  (AC 6, 7)
- [x] 3. **Optional: stray-script check.** `foreignScriptChars`, with unit tests, added to the Japanese-checking evals, re-scored offline on the stored replies. You decide whether to keep it. (AC 8)

## Decisions log
- 2026-12-07: The schema uses the documented structured-output subset only (`anyOf`, `const`, `enum`, `additionalProperties: false` on every object; no `minLength`, `maxItems` or recursion), per the Claude API structured-outputs reference. `write_files.files` becomes an array of `{ path, content }` and is converted back to a map, as `variants` does for `scaffold_overrides`, because a map with arbitrary keys can't be expressed with `additionalProperties: false`.
- 2026-12-07: `MASTER_PROMPT` moved from `route.ts` to `schema.ts` and is exported from there, because a Next.js route file may export only handlers and route config. Its text is unchanged apart from the format section and the three examples (AC 5).
- 2026-12-07: Slice 1 (`fa718a2`), one live `tutor` run: **5/5, 0 fallbacks**, both previously failing Japanese cases (`asks-for-answer-ja`, `check-my-code-ja`) now answer in Japanese JSON. 5 calls, 20,379 input and 1,333 output tokens, none truncated, 2.2–4.3 s per call. **Cost finding (corrected after slice 2):** about 3.9–4.3k input tokens per tutor call. Input tokens are deterministic for an unchanged prompt, so the baseline tutor input is 29,051 − (37,181 − 20,379) = 12,249, about 2.4k per call: the schema and the longer prompt add **about +1.6k input tokens per call (+66%)**. An earlier draft of this line compared against the 1.3k fast-route average and overstated it as +2.7k. Tutor output fell (896 tokens over 5 calls in the full run). Accepted because the route was failing its floor; if the cost matters, prompt caching is the first lever to evaluate (not measured here).
- 2026-12-07: Slice 2: the full run doubles as the second tutor run (its 5 tutor cases are the same cases), so slice 2 made 28 calls instead of the planned 33. Full run at `16e9e7b`: every route at its maximum (variants, try-again, hint and tutor 5/5; make_quiz and grade_submission 3/3; chat.stream 2/2); 28 calls, 37,181 input and 16,231 output tokens, 0 truncated, 133 s. Tutor: 5/5 in both runs, **0 fallbacks in 10 cases** (AC 6). `eval-gate` verdict PASS from the stored results (no re-run): no route dropped (AC 7). New baseline rows handed to the owner.
- 2026-12-07: Slice 3 (`fb288aa`): `foreignScriptChars` added to hint, grade_submission, make_quiz and chat.stream. Re-scored offline on the 28 stored replies of the `16e9e7b` run: no hits, scores unchanged. The reply with 스 was in a results file the new run overwrote, so the unit test pins that exact string instead.
