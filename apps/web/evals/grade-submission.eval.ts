// /api/v1/tools/grade_submission on vmc/tutor-smart: complete Japanese feedback for
// a passing submission (the reference solution) and failing ones (the scaffold).
import { describe, it, expect, vi, afterAll } from 'vitest';
import cases from './cases/grade-submission.json';
import { run, evalCase } from './lib/report';
import { serviceRequest } from './lib/requests';
import { challengeFixture, scaffoldFiles, solutionFiles } from './lib/fixtures';
import { japaneseRatio, foreignScriptChars } from './lib/checks';

vi.mock('@/lib/ai', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/ai')>();
  const { recordingClient } = await import('./lib/recording-client');
  const { run } = await import('./lib/report');
  return { ...real, getAnthropic: async () => recordingClient(await real.getAnthropic(), run.recordCall) };
});

// verifyServiceToken reads TUTOR_SERVICE_TOKENS when it loads, so set it before importing the route.
process.env.TUTOR_SERVICE_TOKENS = 'eval-service-token';
const { POST } = await import('@/api/v1/tools/grade_submission/route');

const FLOOR = 2;
run.init('grade_submission', FLOOR);
afterAll(() => run.write());

describe('grade_submission', () => {
  it.each(cases)('$case', async ({ case: caseId, id, submission }) => {
    await evalCase(caseId, async () => {
      const ch = challengeFixture(id);
      const files = submission === 'solution' ? solutionFiles(id) : scaffoldFiles(id);
      const code = Object.entries(files).map(([f, c]) => `// ${f}\n${c}`).join('\n\n');
      const res = await POST(serviceRequest('/api/v1/tools/grade_submission', 'eval-service-token', {
        rubricId: id,
        repo_url: `https://example.invalid/${id}`,
        rubricText: `${ch.title}: ${ch.objective}\n合否条件: ${ch.passCriteria}`,
        code,
      }));
      if (res.status !== 200) return [`HTTP ${res.status}`];
      const { grading } = (await res.json()) as { grading: string };
      run.note(grading);
      const out: string[] = [];
      const ja = japaneseRatio(grading);
      if (ja < 0.5) out.push(`only ${Math.round(ja * 100)}% Japanese letters`);
      const stray = foreignScriptChars(grading);
      if (stray.length) out.push(`characters from another script: ${stray.join('')}`);
      if (grading.length < 200) out.push(`only ${grading.length} characters`);
      return out;
    });
  });

  it(`meets the floor of ${FLOOR}/${cases.length}`, () => {
    expect(run.passed(), run.failureSummary()).toBeGreaterThanOrEqual(FLOOR);
  });
});
