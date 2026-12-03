# AI Coding Interactive Tutor

**An intelligent, adaptive web-based coding tutor powered by Claude AI**

---

## Overview

An interactive learning platform that teaches web development fundamentals through hands-on coding challenges. Students write real code in a browser-based editor, receive instant automated feedback, and get personalized guidance from an AI tutor powered by Claude.

### Part of the Vercel software factory demo

This repo is the target repository (`FACTORY_REPO`) for the **eve software factory** in the sibling project [`eve-software-factory-template`](../eve-software-factory-template) (Foreman). The factory takes an issue, plans it, implements it in a sandbox, pushes a `factory/<id>` branch here, and opens a draft PR. Its reviewer judges the pushed branch, Vercel CI and the Preview deployment; a person marks the PR ready and merges.

What that means for this repo:

- **Commands the factory runs** are recorded in [`CLAUDE.md`](CLAUDE.md) (install, full suite, single test file).
- **The same guardrails apply to agents and people:** see [Engineering workflow](#engineering-workflow).
- **`main` is protected:** every change lands through a PR with one approving review. No agent merges.

### Key Features

- **240 Progressive Challenges** across HTML, CSS, JavaScript, and Full Stack
- **160 Enhanced Challenges** with progressive hints, multiple solutions, and real-world context
- **AI Tutor Chat** — floating chat panel with suggested questions, collapsible sections, and expandable view
- **Solution Unlocking** after 3 genuine attempts (encourages learning before viewing answers)
- **Live Code Editor** with Monaco Editor and real-time preview sandbox
- **Automated Testing** runs server-side via JSDOM
- **AI Theme Variants** generates themed versions of challenges, with replies held to a strict JSON schema
- **User Authentication** via Better Auth (email/password, GitHub, Google)
- **Model calls through Vercel AI Gateway** using two virtual models, `vmc/tutor-fast` and `vmc/tutor-smart`. The model behind each alias can be changed in the Gateway in about a minute, without a code change or redeploy
- **No Anthropic key in the app:** deployments authenticate to the Gateway with their Vercel OIDC token, and the Anthropic key is stored in the Gateway (BYOK)

---

## Tech Stack

- **Frontend**: Next.js 15, React 19, TypeScript, Tailwind CSS
- **Editor**: Monaco Editor (VS Code's editor engine)
- **AI**: Claude through Vercel AI Gateway virtual models (`vmc/tutor-fast`, `vmc/tutor-smart`); see [docs/AI_GATEWAY.md](docs/AI_GATEWAY.md)
- **Auth**: Better Auth (users and sessions stored in PostgreSQL)
- **Testing**: JSDOM (server-side DOM testing)
- **Database**: PostgreSQL via Prisma (required for auth; tasks can still come from local JSON files)
- **Deployment**: Vercel

---

## Quick Start

### Prerequisites

- Node.js 24 and pnpm 9.15
- Vercel CLI, logged in (`vercel login`) and linked to the project (`vercel link`), or an AI Gateway API key
- PostgreSQL database (for users and sessions)

### Installation

```bash
git clone <your-repo-url>
cd aict-main

pnpm install

cd apps/web
cp .env.example .env.local
```

### Configuration

Edit `apps/web/.env.local`:

```bash
# Required
DATABASE_URL=postgresql://...
BETTER_AUTH_SECRET=...        # openssl rand -base64 32
BETTER_AUTH_URL=http://localhost:3000

# Optional: OAuth sign-in (each provider is enabled only when both are set)
GITHUB_CLIENT_ID=...
GITHUB_CLIENT_SECRET=...
GOOGLE_CLIENT_ID=...
GOOGLE_CLIENT_SECRET=...

# Optional: AI Gateway API key. Leave unset to authenticate with your
# Vercel CLI login (OIDC). Models are chosen in the Gateway, not here.
# AI_GATEWAY_API_KEY=...

# Data source: "local" uses JSON files, "db" uses PostgreSQL
TASKS_SOURCE=local

# Required only if TASKS_SOURCE=db
DATABASE_URL="postgresql://..."

NEXT_PUBLIC_APP_URL=http://localhost:3000
```

### Run

```bash
cd apps/web
pnpm dev
```

Open [http://localhost:3000/learn](http://localhost:3000/learn) to start.

---

## Project Structure

```
aict-main/
├── apps/web/
│   ├── app/
│   │   ├── api/
│   │   │   ├── eval/              # Test execution (JSDOM)
│   │   │   ├── tasks/             # Challenge loading
│   │   │   ├── tutor/             # AI tutor chat
│   │   │   ├── variants/          # AI theme generation
│   │   │   ├── attempts/          # Attempt tracking
│   │   │   ├── mastery/           # Mastery scoring
│   │   │   └── v1/                # Extended AI API (streaming, RAG, grading)
│   │   ├── components/
│   │   │   ├── ChatPanel.tsx      # AI tutor chat interface
│   │   │   ├── AITutorHelper.tsx  # Suggested questions panel
│   │   │   ├── ChallengeDetails.tsx
│   │   │   ├── CodeEditor.tsx     # Monaco editor wrapper
│   │   │   ├── PreviewSandbox.tsx
│   │   │   ├── SolutionModal.tsx
│   │   │   └── TestPanel.tsx
│   │   ├── learn/                 # Main learning page
│   │   └── lib/                   # Utilities and helpers
│   ├── data/
│   │   ├── html_challenges_40.json
│   │   ├── css_challenges_40.json
│   │   ├── js_logic_challenges_40.json
│   │   ├── full_web_challenges_40.json
│   │   └── tasks.levels.json      # Merged challenges (used by the app)
│   ├── scripts/                   # Challenge merge scripts
│   └── prisma/                    # Schema and migrations
└── scripts/                       # Root-level challenge generation/seeding
```

---

## Features

### AI Tutor Chat

A floating chat panel available on every challenge. Features:

- **Suggested questions** — collapsible pill that pre-fills common questions ("I'm stuck", "explain the concept", etc.) directly into the input field
- **Expandable window** — toggle button resizes the panel from compact (`384×600px`) to large (`560px × 80vh`)
- **Full context** — the tutor receives the current challenge, your code, test results, and available hints on every message

### Solution Locking

Solutions are locked until 3 run-tests attempts, shown with a progress indicator (`🔒 Solution 2/3`). This discourages students from skipping to answers before genuinely trying.

### Progressive Hints

Each enhanced challenge has 3 hint levels accessible from the Hints tab:
- **Level 1**: General concept guidance
- **Level 2**: More specific direction
- **Level 3**: Near-complete solution

### AI Theme Variants

Click **"Generate AI Variant"** to get a themed rewrite of the current challenge (e.g., space theme, cooking theme) while keeping the same tests. Useful for varied practice.

The model's reply is constrained by a strict JSON schema, so it always parses. The **Try again** variant (`/api/v1/challenges/[slug]/try-again`) works the same way: the model rewrites only the title and starter code, and the challenge's own tests are always kept, so grading stays deterministic.

### Model routing (AI Gateway)

Every Claude call goes through `apps/web/app/lib/ai.ts`. It's the only place a client is built, and it uses one of two aliases:

| Alias | Used by | Current model (fallback) |
|---|---|---|
| `vmc/tutor-fast` | hints, try-again, tutor chat, variants (low effort) | Claude Haiku 5.5 (Haiku 4.5) |
| `vmc/tutor-smart` | grading, quizzes, streaming chat | Claude Sonnet 5.5 (Sonnet 5) |

To switch a model, run `vercel ai-gateway virtual-models update <alias> --model <id>`. No env vars, no redeploy. Setup, auth and usage queries are in [docs/AI_GATEWAY.md](docs/AI_GATEWAY.md).

### Test Execution

Tests run server-side at `/api/eval` using JSDOM — the client sends code, the server creates a virtual DOM and executes assertions, and results are returned. No untrusted code runs client-side.

---

## Development

### Scripts

```bash
# From apps/web/
pnpm dev          # Start development server (default port 3000)
pnpm build        # Production build
pnpm start        # Start production server
pnpm lint         # ESLint
pnpm type-check   # TypeScript check

# From repo root
pnpm gen:challenges   # Generate challenge data
pnpm seed:challenges  # Seed database with challenges
```

### Updating Challenges

Edit the source JSON files in `apps/web/data/`, then run the corresponding merge script:

```bash
cd apps/web
node scripts/merge-html-challenges.js       # after editing html_challenges_40.json
node scripts/merge-css-challenges.js        # after editing css_challenges_40.json
node scripts/merge-js-challenges.js         # after editing js_logic_challenges_40.json
node scripts/merge-fullstack-challenges.js  # after editing full_web_challenges_40.json
```

These update `tasks.levels.json`, which is what the app reads.

### Using a Database

```bash
# Set TASKS_SOURCE=db in .env.local, then:
npx prisma generate
npx prisma migrate dev
npx prisma db seed
```

---

## Engineering workflow

Every change, by a person or an agent, follows [`.claude/workflow.md`](.claude/workflow.md). Hooks in `.claude/settings.json` and the `guardrails` GitHub Action enforce part of it.

1. **Spec:** non-trivial work starts with a plan in `docs/plans/` that has testable acceptance criteria. Example: [`2026-12-03-ai-gateway-virtual-models.md`](docs/plans/2026-12-03-ai-gateway-virtual-models.md).
2. **TDD, one slice at a time:** write a failing test first, then the minimal change, then a small commit.
3. **Debug by hypothesis:** reproduce, then confirm one root cause, then add a regression test.
4. **Independent review:** fresh-context `code-reviewer` and `test-auditor` agents (`.claude/agents/`).
5. **Ship:** run the full checks, map every criterion to a test, and write a PR description with evidence.

The same tasks Vercel CI runs:

```bash
pnpm turbo run type-check test lint
```

A guard test (`apps/web/app/lib/no-legacy-model-config.test.ts`) fails the build if any code reads an Anthropic key or a model env var, or builds its own Claude client.

---

## Deployment (Vercel)

Set these environment variables in your Vercel project. Model calls need none:
deployments authenticate to AI Gateway with their OIDC token (see
[docs/AI_GATEWAY.md](docs/AI_GATEWAY.md)).

```
BETTER_AUTH_SECRET
BETTER_AUTH_URL       # production URL; previews use the request origin
GITHUB_CLIENT_ID / GITHUB_CLIENT_SECRET   # optional
GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET   # optional
TASKS_SOURCE=local
DATABASE_URL          # required (auth)
NEXT_PUBLIC_APP_URL
```

The build command is set in `vercel.json` (`prisma generate`, then `next build` in `apps/web`).

---

## Challenge Data Format

```json
{
  "id": "html-001",
  "title": "Headings 101",
  "description": "Create a document with one <h1> and two <h2> elements...",
  "difficulty": 1,
  "category": "html",
  "scaffold": {
    "index.html": "...",
    "style.css": "...",
    "script.js": "..."
  },
  "tests": [
    {
      "id": "t1",
      "description": "Has one h1 element",
      "type": "dom",
      "code": "const passed = []; ..."
    }
  ],
  "hints": [
    { "level": 1, "text": "Use <h1> for the main title..." },
    { "level": 2, "text": "You need exactly one h1 and two h2." },
    { "level": 3, "text": "<h1>My Page</h1><h2>Section 1</h2>..." }
  ],
  "solutions": [
    {
      "id": "minimal",
      "files": { "index.html": "..." }
    }
  ]
}
```

---

## License

MIT
