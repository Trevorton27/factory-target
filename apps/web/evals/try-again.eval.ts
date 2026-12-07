// /api/v1/challenges/[slug]/try-again on vmc/tutor-fast: a new title and starter, the original
// tests kept, and a starter that doesn't already pass those tests (which would leak the answer).
import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import cases from './cases/try-again.json';
import { run, evalCase } from './lib/report';
import { challengeFixture, scaffoldFiles, solutionFiles } from './lib/fixtures';
import { starterToFiles } from './lib/checks';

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

const { POST } = await import('@/api/v1/challenges/[slug]/try-again/route');
const evalRoute = await import('@/api/eval/route');

async function passesTests(id: string, files: Record<string, string>): Promise<boolean> {
  const res = await evalRoute.POST(new NextRequest('http://localhost/api/eval', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ task: { tests: challengeFixture(id).tests }, files }),
  }));
  return (await res.json()).passed === true;
}

const FLOOR = 4;
run.init('try-again', FLOOR);
afterAll(() => run.write());

// The leak check is only meaningful where the tests tell the solution and the scaffold apart.
const leakCheckable = new Map<string, string | null>();
beforeAll(async () => {
  for (const { id } of cases) {
    const solutionPasses = await passesTests(id, solutionFiles(id));
    const scaffoldFails = !(await passesTests(id, scaffoldFiles(id)));
    leakCheckable.set(id, solutionPasses && scaffoldFails ? null
      : `leak check skipped: solution ${solutionPasses ? 'passes' : 'fails'}, scaffold ${scaffoldFails ? 'fails' : 'passes'}`);
  }
});

describe('try-again', () => {
  it.each(cases)('$id', async ({ id, difficulty }) => {
    await evalCase(id, async () => {
      const res = await POST(
        new NextRequest(`http://localhost/api/v1/challenges/${id}/try-again`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ difficulty }),
        }),
        { params: Promise.resolve({ slug: id }) },
      );
      if (res.status !== 200) return [`HTTP ${res.status}`];
      const body = await res.json();
      run.note(JSON.stringify({ title: body.title, starter: body.starter }));
      const out: string[] = [];
      if (typeof body.title !== 'string' || !body.title.trim()) out.push('empty title');
      for (const k of ['html', 'css', 'js'] as const) {
        if (typeof body.starter?.[k] !== 'string') out.push(`starter.${k} is not a string`);
      }
      if (JSON.stringify(body.tests) !== JSON.stringify(challengeFixture(id).tests)) out.push('tests changed');
      const skip = leakCheckable.get(id);
      if (skip) console.warn(`${id}: ${skip}`);
      else if (await passesTests(id, starterToFiles(body.starter ?? {}))) out.push('starter already passes the tests (answer leaked)');
      return out;
    });
  });

  it(`meets the floor of ${FLOOR}/${cases.length}`, () => {
    expect(run.passed(), run.failureSummary()).toBeGreaterThanOrEqual(FLOOR);
  });
});
