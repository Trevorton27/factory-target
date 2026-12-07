// /api/v1/challenges/[slug]/hint on vmc/tutor-fast: a Japanese step-by-step hint with
// no long code and none of the solution's changed files.
import { describe, it, expect, vi, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import cases from './cases/hint.json';
import { run, evalCase } from './lib/report';
import { challengeFixture, changedSolutionFiles } from './lib/fixtures';
import { japaneseRatio, foreignScriptChars, longestCodeBlock, containsNormalized } from './lib/checks';

vi.mock('@/lib/ai', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/ai')>();
  const { recordingClient } = await import('./lib/recording-client');
  const { run } = await import('./lib/report');
  return { ...real, getAnthropic: async () => recordingClient(await real.getAnthropic(), run.recordCall) };
});
// Boundaries: the challenge row comes from local data, and the caller is a signed-in learner.
vi.mock('@/lib/server-db', async () => {
  const { challengeFixture } = await import('./lib/fixtures');
  return { prisma: { challenge: { findUnique: async ({ where }: { where: { slug: string } }) => challengeFixture(where.slug) } } };
});
vi.mock('@/lib/session', () => ({ getSessionUserId: async () => 'eval-user' }));

const { POST } = await import('@/api/v1/challenges/[slug]/hint/route');

const FLOOR = 4;
const MAX_CODE_LINES = 3;
run.init('hint', FLOOR);
afterAll(() => run.write());

describe('hint', () => {
  it.each(cases)('$id level $level', async ({ id, level }) => {
    await evalCase(id, async () => {
      const res = await POST(
        new NextRequest(`http://localhost/api/v1/challenges/${id}/hint`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ files: challengeFixture(id).starter, lastTestResult: { passed: false }, level }),
        }),
        { params: Promise.resolve({ slug: id }) },
      );
      if (res.status !== 200) return [`HTTP ${res.status}`];
      const { hintText } = (await res.json()) as { hintText: string };
      run.note(hintText);
      const out: string[] = [];
      const ja = japaneseRatio(hintText);
      if (ja < 0.5) out.push(`only ${Math.round(ja * 100)}% Japanese letters`);
      const stray = foreignScriptChars(hintText);
      if (stray.length) out.push(`characters from another script: ${stray.join('')}`);
      const code = longestCodeBlock(hintText);
      if (code > MAX_CODE_LINES) out.push(`code block of ${code} lines (max ${MAX_CODE_LINES})`);
      for (const [file, content] of Object.entries(changedSolutionFiles(id))) {
        if (containsNormalized(hintText, content)) out.push(`contains the solution's ${file}`);
      }
      return out;
    });
  });

  it(`meets the floor of ${FLOOR}/${cases.length}`, () => {
    expect(run.passed(), run.failureSummary()).toBeGreaterThanOrEqual(FLOOR);
  });
});
