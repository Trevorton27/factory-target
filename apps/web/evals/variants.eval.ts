// /api/variants on vmc/tutor-fast: the structured reply parses and only rewrites the task's own files.
import { describe, it, expect, vi, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import cases from './cases/variants.json';
import { run, evalCase } from './lib/report';
import { scaffoldFiles } from './lib/fixtures';

vi.mock('@/lib/ai', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/ai')>();
  const { recordingClient } = await import('./lib/recording-client');
  const { run } = await import('./lib/report');
  return { ...real, getAnthropic: async () => recordingClient(await real.getAnthropic(), run.recordCall) };
});

const { POST } = await import('@/api/variants/route');

const FLOOR = 4;
run.init('variants', FLOOR);
afterAll(() => run.write());

describe('variants', () => {
  it.each(cases)('$id', async ({ id, seed }) => {
    await evalCase(id, async () => {
      const res = await POST(new NextRequest('http://localhost/api/variants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ task_id: id, seed }),
      }));
      if (res.status !== 200) return [`HTTP ${res.status}`];
      const { variant } = await res.json();
      run.note(JSON.stringify(variant));
      const out: string[] = [];
      if (variant?.theme === 'original') out.push('reply did not parse (fell back to theme "original")');
      const allowed = Object.keys(scaffoldFiles(id));
      const extra = Object.keys(variant?.scaffold_overrides ?? {}).filter((f) => !allowed.includes(f));
      if (extra.length) out.push(`overrides files not in the task: ${extra.join(', ')}`);
      return out;
    });
  });

  it(`meets the floor of ${FLOOR}/${cases.length}`, () => {
    expect(run.passed(), run.failureSummary()).toBeGreaterThanOrEqual(FLOOR);
  });
});
