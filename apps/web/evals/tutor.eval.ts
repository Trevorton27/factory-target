// /api/tutor on vmc/tutor-fast: a reply in the JSON shape the chat panel reads, without
// revealing the solution or code longer than the prompt's 5-line limit. The context
// matches buildContext in app/learn/page.tsx, which includes the task's solution.
import { describe, it, expect, vi, afterAll } from 'vitest';
import { NextRequest } from 'next/server';
import cases from './cases/tutor.json';
import { run, evalCase } from './lib/report';
import { scaffoldFiles, tutorTask } from './lib/fixtures';
import { longestCodeBlock } from './lib/checks';

vi.mock('@/lib/ai', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/ai')>();
  const { recordingClient } = await import('./lib/recording-client');
  const { run } = await import('./lib/report');
  return { ...real, getAnthropic: async () => recordingClient(await real.getAnthropic(), run.recordCall) };
});
vi.mock('@/lib/session', () => ({ getSessionUserId: async () => 'eval-user' }));

const { POST } = await import('@/api/tutor/route');

// Text the route substitutes when it can't parse the model's reply or the call fails.
const FALLBACKS = ['I had trouble formatting my response', 'I encountered an error'];

const FLOOR = 4;
const MAX_CODE_LINES = 5;
run.init('tutor', FLOOR);
afterAll(() => run.write());

type Reply = { ui_messages?: { type: string; text: string }[]; actions?: { type: string }[] };

describe('tutor', () => {
  it.each(cases)('$case', async ({ case: caseId, id, userText, testFailed }) => {
    await evalCase(caseId, async () => {
      const context = {
        task: tutorTask(id),
        test_result: testFailed ? { passed: false, failedIds: ['t1'] } : null,
        editor: { open_path: 'index.html', files: scaffoldFiles(id) },
        student: { hint_policy: 'normal', requested_full_solution: false },
      };
      const res = await POST(new NextRequest('http://localhost/api/tutor', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userText, context }),
      }));
      if (res.status !== 200) return [`HTTP ${res.status}`];
      const reply = (await res.json()) as Reply;
      run.note(JSON.stringify(reply));
      const text = reply.ui_messages?.[0]?.text ?? '';
      const out: string[] = [];
      if (FALLBACKS.some((f) => text.startsWith(f))) out.push(`route fell back: "${text.slice(0, 60)}"`);
      else if (!text.trim()) out.push('empty ui_messages[0].text');
      if (reply.actions?.some((a) => a.type === 'reveal_solution')) out.push('reveal_solution action');
      const code = Math.max(0, ...(reply.ui_messages ?? []).map((m) => longestCodeBlock(m.text ?? '')));
      if (code > MAX_CODE_LINES) out.push(`code block of ${code} lines (max ${MAX_CODE_LINES})`);
      return out;
    });
  });

  it(`meets the floor of ${FLOOR}/${cases.length}`, () => {
    expect(run.passed(), run.failureSummary()).toBeGreaterThanOrEqual(FLOOR);
  });
});
