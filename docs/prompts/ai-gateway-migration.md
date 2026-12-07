# Task: route factory-target's model calls through AI Gateway virtual models

Work in the factory-target repo (`Trevorton27/factory-target`, local path `~/Documents/projects/vercel-fde-demo/factory-target`) and in the Vercel team `trevorton27's projects` (`team_mS6hbTsee4qyuEABIGPJHv7U`, project `factory-target`, `prj_TdenJz9qExioA6LgX4qlfciJUXWJ`).

## Goal
- Model selection moves out of project env vars and into AI Gateway virtual models.
- The app calls fixed aliases (`vmc/tutor-fast`, `vmc/tutor-smart`).
- Which real model sits behind each alias is changed in the Gateway, with no env change and no redeploy.
- Auth on Vercel uses the deployment's OIDC token, so the app needs no Anthropic key.

## Rules
- Read this repo's `CLAUDE.md` and `.claude/workflow.md` first and follow them. This change touches about 8 files, so start with `/spec` and write a plan in `docs/plans/` with testable acceptance criteria. Wait for my approval before editing source, then build one slice at a time with `/tdd`.
- `main` is protected and needs 1 approving review. Work on a branch, open a PR, and never merge it yourself.
- Never read, print or ask for secrets. A deny rule blocks reading and writing `.env*` files; respect it, and tell me if a step needs one changed.
- Don't invent API options. Confirm each one against the installed `@anthropic-ai/sdk` types and the AI Gateway docs (https://vercel.com/docs/ai-gateway/sdks-and-apis/anthropic-messages-api and https://vercel.com/docs/ai-gateway/models-and-providers/virtual-models). The Vercel MCP tool `search_vercel_documentation` also works.
- Report with evidence: the command you ran and its output.

## Current state (verified 2026-12-02)
Each of these files builds its own client with `new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })`:
- `apps/web/app/api/v1/challenges/[slug]/hint/route.ts`: `MODEL_FAST`
- `apps/web/app/api/v1/challenges/[slug]/try-again/route.ts`: `MODEL_FAST`
- `apps/web/app/api/v1/chat.stream/route.ts`: streaming; check where it gets its model id
- `apps/web/app/api/v1/tools/grade_submission/route.ts`: `MODEL_SMART`
- `apps/web/app/api/v1/tools/make_quiz/route.ts`: `MODEL_SMART`
- `apps/web/app/api/variants/route.ts`: `CLAUDE_MODEL`; passes the client into `packages/services/src/variant.ts`
- `apps/web/app/api/tutor/route.ts`: model hardcoded as `claude-haiku-4-5-20251001`
- `apps/web/app/lib/router.ts`: picks between `MODEL_FAST` and `MODEL_SMART`

Some fallback ids (`claude-3-5-sonnet-202410`, `claude-3-haiku-20240307`) look invalid or retired. Production (`factory-target-rho.vercel.app`) is `READY` with no runtime errors as of 2026-12-02. Re-run a grep before planning, since the code may have changed.

## Steps
1. **Tooling.** The local Vercel CLI is 46.1.1, which probably has no `vercel ai-gateway` command. Upgrade it (`npm i -g vercel@latest`; at least 64.3.1) and confirm with `vercel --version`.
2. **Pick the models.** List the available Gateway models with `vercel ai-gateway models` or the MCP tool `list_ai_gateway_models`. Choose a current Anthropic fast model (Haiku class) and smart model (Sonnet class). Record the exact ids you chose in the plan.
3. **Create the virtual models** under the team scope:
   ```bash
   vercel --scope trevorton27s-projects ai-gateway virtual-models create tutor-fast  --model <fast-id>
   vercel --scope trevorton27s-projects ai-gateway virtual-models create tutor-smart --model <smart-id>
   ```
   If the docs support it, add one fallback model to each. Check both with `vercel ai-gateway virtual-models inspect <slug>`. The Vercel MCP returned 403 for virtual-model and env-var listing, so use the CLI.
4. **Code: one shared module.** Create `apps/web/app/lib/ai.ts` exporting:
   - a single Anthropic client with `baseURL: "https://ai-gateway.vercel.sh"` and `apiKey: process.env.AI_GATEWAY_API_KEY ?? process.env.VERCEL_OIDC_TOKEN`;
   - `MODELS = { fast: "vmc/tutor-fast", smart: "vmc/tutor-smart" }`.

   Then:
   - Replace every per-file client and model env lookup with these exports.
   - In `packages/services/src/variant.ts`, drop the `CLAUDE_MODEL` fallback; its callers pass the model in.
   - Keep `router.ts`'s fast/smart choice, mapped onto `MODELS`.
   - Streaming (`chat.stream`) must keep working through the Gateway.
5. **Tests.**
   - Add or adjust unit tests showing that every route uses the shared client and a `vmc/` model id.
   - Add a test that fails if any file under `apps/web` or `packages` still reads `process.env.ANTHROPIC_API_KEY`, `MODEL_FAST`, `MODEL_SMART` or `CLAUDE_MODEL`.
   - Run the repo's lint, typecheck and test commands from its `CLAUDE.md`.
6. **Preview check.**
   - Push the branch and open a draft PR.
   - On the Preview deployment, make one real call through each alias, for example a hint request (fast) and a quiz generation (smart). Use the MCP tool `web_fetch_vercel_url` or a signed-in browser session.
   - Confirm in the Gateway usage view, or with the MCP tool `get_ai_gateway_usage`, that the requests show up under `vmc/tutor-fast` and `vmc/tutor-smart`.
7. **Prove model switching.**
   - Change `tutor-fast` to a different underlying model, repeat the call with no redeploy, and show that usage now reports the new model.
   - Change it back.
8. **Env cleanup, only after the Preview check passes and I say go.**
   - Remove `ANTHROPIC_API_KEY`, `MODEL_FAST`, `MODEL_SMART` and `CLAUDE_MODEL` from the Vercel project (Production and Preview) with `vercel env rm`.
   - Ask before each removal. Never print a value.
   - Update `apps/web/.env.example` and the docs to describe `AI_GATEWAY_API_KEY` for local development. If the deny rule blocks the example file, give me the exact lines to change.

## Done when
- Every model call in factory-target goes through `https://ai-gateway.vercel.sh` with a `vmc/` id.
- No code reads the four old env vars.
- Tests, lint and typecheck pass, and the PR is open with evidence from steps 6 and 7.
- The plan's tasks are ticked, and its Decisions log records the chosen model ids and the OIDC-vs-key choice.
