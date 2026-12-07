// /api/v1/tools/make_quiz on vmc/tutor-smart: a complete Japanese quiz.
import { describe, it, expect, vi, afterAll } from 'vitest';
import cases from './cases/make-quiz.json';
import { run, evalCase } from './lib/report';
import { serviceRequest } from './lib/requests';
import { japaneseRatio, foreignScriptChars } from './lib/checks';

vi.mock('@/lib/ai', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/ai')>();
  const { recordingClient } = await import('./lib/recording-client');
  const { run } = await import('./lib/report');
  return { ...real, getAnthropic: async () => recordingClient(await real.getAnthropic(), run.recordCall) };
});

// verifyServiceToken reads TUTOR_SERVICE_TOKENS when it loads, so set it before importing the route.
process.env.TUTOR_SERVICE_TOKENS = 'eval-service-token';
const { POST } = await import('@/api/v1/tools/make_quiz/route');

const FLOOR = 2;
run.init('make_quiz', FLOOR);
afterAll(() => run.write());

describe('make_quiz', () => {
  it.each(cases)('$case', async ({ case: caseId, topic, difficulty, n }) => {
    await evalCase(caseId, async () => {
      const res = await POST(serviceRequest('/api/v1/tools/make_quiz', 'eval-service-token', { topic, difficulty, n }));
      if (res.status !== 200) return [`HTTP ${res.status}`];
      const { quiz } = (await res.json()) as { quiz: string };
      run.note(quiz);
      const out: string[] = [];
      const ja = japaneseRatio(quiz);
      if (ja < 0.5) out.push(`only ${Math.round(ja * 100)}% Japanese letters`);
      const stray = foreignScriptChars(quiz);
      if (stray.length) out.push(`characters from another script: ${stray.join('')}`);
      if (quiz.length < 200) out.push(`only ${quiz.length} characters`);
      return out;
    });
  });

  it(`meets the floor of ${FLOOR}/${cases.length}`, () => {
    expect(run.passed(), run.failureSummary()).toBeGreaterThanOrEqual(FLOOR);
  });
});
