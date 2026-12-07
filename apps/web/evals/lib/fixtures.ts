// Challenge fixtures for the evals, built from the local challenge data in apps/web/data/.
// hint and try-again read a Prisma `Challenge` row; the evals mock that lookup with these.
import { readFileSync } from 'node:fs';
import path from 'node:path';

type Files = Record<string, string>;
type RawChallenge = {
  id: string;
  title: string;
  description: string;
  scaffold: Files;
  tests: { id: string; description?: string }[];
  hints?: { level: number; text: string }[];
  solutions?: { files: Files }[];
};

export type ChallengeFixture = {
  title: string;
  objective: string;
  passCriteria: string;
  starter: { html: string; css: string; js: string };
  tests: RawChallenge['tests'];
  paramsSchema: null;
  hintTemplates: { level: number; text: string }[];
};

const DATA_FILES = ['html_challenges_40.json', 'css_challenges_40.json', 'js_logic_challenges_40.json', 'full_web_challenges_40.json'];
const dataDir = path.resolve(__dirname, '..', '..', 'data');

let cache: RawChallenge[] | null = null;
function all(): RawChallenge[] {
  cache ??= DATA_FILES.flatMap((f) => JSON.parse(readFileSync(path.join(dataDir, f), 'utf8')) as RawChallenge[]);
  return cache;
}

function raw(id: string): RawChallenge {
  const found = all().find((c) => c.id === id);
  if (!found) throw new Error(`No challenge ${id} in ${DATA_FILES.join(', ')}`);
  return found;
}

export function challengeFixture(id: string): ChallengeFixture {
  const c = raw(id);
  return {
    title: c.title,
    objective: c.description,
    passCriteria: c.tests.map((t) => t.description ?? t.id).join(' / '),
    starter: { html: c.scaffold['index.html'] ?? '', css: c.scaffold['style.css'] ?? '', js: c.scaffold['script.js'] ?? '' },
    tests: c.tests,
    paramsSchema: null,
    hintTemplates: (c.hints ?? []).map(({ level, text }) => ({ level, text })),
  };
}

/** The challenge's first reference solution, as files. */
export function solutionFiles(id: string): Files {
  const files = raw(id).solutions?.[0]?.files;
  if (!files) throw new Error(`Challenge ${id} has no solution`);
  return files;
}

/** Solution files whose content differs from the scaffold: the part a reply must not give away. */
export function changedSolutionFiles(id: string): Files {
  const scaffold = raw(id).scaffold;
  return Object.fromEntries(Object.entries(solutionFiles(id)).filter(([f, content]) => content.trim() !== (scaffold[f] ?? '').trim()));
}

/** The task as the learn page sends it to /api/tutor (see buildContext in app/learn/page.tsx), solution included. */
export function tutorTask(id: string): Omit<RawChallenge, 'solutions'> & { solution: Files } {
  const { solutions: _omit, ...task } = raw(id);
  void _omit;
  return { ...task, hints: task.hints ?? [], solution: solutionFiles(id) };
}

/** The challenge's scaffold, as files. */
export function scaffoldFiles(id: string): Files {
  return raw(id).scaffold;
}
