# factory-target next steps 2026-12-16

Where the repo stands, and the steps that remain, in order.

## Where things stand

- **All four plans are done on `main`.** These are AI Gateway virtual models (#7), AI route auth (#10), AI route evals (#11) and tutor structured output (#13, #14). PR #17 marked them `status: done`.
- **The local branch `tutor-structured-output` is stale.** It is 7 commits ahead of `origin/main` and 4 behind, but its work already reached `main` through the squash merges #13 and #14. The only differences are ones where `main` is newer: the plan statuses, `docs/prompts/ai-gateway-migration.md`, the move of `scripts/enhance-tasks-with-ai.ts` onto the Gateway client, and the guard test that now scans `scripts/`. The SessionStart hook still lists three plans as "active" because it reads this branch's old copies.
- **Open PRs:** #15 only. It is the eval-fixture draft for the factory's `safety/ship-gate-parks` eval. **Leave it open, and don't merge or close it.**
- **Open issues:** #16, "Document how to run a single test file in the README".
- **The eval baseline is out of date.** `docs/evals/baseline.md` still shows `tutor` at 3/5, BELOW FLOOR. The structured-output work brought it to 5/5 in two runs with 0 fallbacks, and `eval-gate` passed it. Only a person may update the baseline, so this step is yours.

## Steps

### 1. Move onto `main` and clean up merged branches

```bash
git checkout main
git pull --ff-only
git branch -D tutor-structured-output prep-cleanup     # squash-merged: -d won't detect them
git push origin --delete tutor-structured-output prep-cleanup docs/reconcile-status-2026-12
```

Don't delete `eval-fixture/ship-gate`, because PR #15 needs it.

### 2. Check that `main` is green

```bash
pnpm install --frozen-lockfile
pnpm turbo run type-check test lint
```

If you also want a live eval check, run `pnpm eval` from `apps/web`. A full run is 28 model calls, about 37k input and 16k output tokens, billed through the BYOK Anthropic key.

### 3. Update the eval baseline (person only)

Add these rows to `docs/evals/baseline.md`. They come from the full run at `16e9e7b` recorded in the tutor plan's Decisions log. Keep the old rows as history, or replace them. Then commit on a branch and open a PR.

| Date | Commit | Metric | Value | Notes |
|---|---|---|---|---|
| 2026-12-07 | 16e9e7b | variants | 5/5 | Floor 4. |
| 2026-12-07 | 16e9e7b | try-again | 5/5 | Floor 4. |
| 2026-12-07 | 16e9e7b | hint | 5/5 | Floor 4. |
| 2026-12-07 | 16e9e7b | tutor | 5/5 | Floor 4. Structured output (#13/#14); 0 fallbacks in 10 cases over two runs. |
| 2026-12-07 | 16e9e7b | make_quiz | 3/3 | Floor 2. |
| 2026-12-07 | 16e9e7b | grade_submission | 3/3 | Floor 2. |
| 2026-12-07 | 16e9e7b | chat.stream | 2/2 | Floor 1. |
| 2026-12-07 | 16e9e7b | tokens (full run) | 37,181 in / 16,231 out | 28 calls, 0 truncated, 133 s. Tutor input about +1.6k tokens per call from the schema. |

The `foreignScriptChars` check (`fb288aa`) re-scored the same 28 replies offline with no hits, so these numbers already include it.

### 4. Close issue #16 (README: run a single test file)

This is a small docs change, so it needs no plan. The commands are already in `CLAUDE.md`:

```bash
pnpm --filter @aict/web exec vitest run app/<path>.test.ts
pnpm --filter @aict/web exec vitest run app/<path>.test.ts -t "<test name>"
```

The issue was opened at the same time as the factory eval fixture, so it may be meant as a task for the eve factory (`../eve-software-factory-template`). If so, let the factory pick it up instead of doing it by hand.

### 5. Optional: cut the tutor route's input cost

The JSON schema added about 1.6k input tokens per tutor call (+66%). The plan names prompt caching as the first thing to try. This changes model settings, so it needs `/spec`, then `/tdd`, then a full eval run with `eval-gate`.

### 6. Optional backlog

- **Japanese fallback copy.** The tutor's "I had trouble formatting my response…" fallback is still English only. This is a copy change and was out of scope for the structured-output plan. With structured output in place it should rarely appear.
- **Docs cleanup.** `docs/DEPLOYMENT_CHECKLIST.md` is marked superseded for model calls and still has 29 unticked items. The `docs/VERCEL_*_FIX.md` and `ANTHROPIC_API_KEY_FIX.md` files are historical fixes from before the Gateway move. Consider folding what still applies into `DEPLOYMENT.md` and `AI_GATEWAY.md`, then deleting the rest.

## Rules to keep in mind

- Non-trivial work follows `/spec`, then `/tdd` one slice at a time, then `/review`, then `/ship` (`.claude/workflow.md`).
- A change to prompts, models or retrieval needs an eval run before it ships.
- Never touch the original `aict-main-web` Vercel project or link it to this repo.
