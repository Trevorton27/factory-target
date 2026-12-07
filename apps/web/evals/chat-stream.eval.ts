// /api/v1/chat.stream on vmc/tutor-smart: a server-sent event stream of token events
// followed by one done event, with no error event, and a Japanese answer.
import { describe, it, expect, vi, afterAll } from 'vitest';
import cases from './cases/chat-stream.json';
import { run, evalCase } from './lib/report';
import { serviceRequest } from './lib/requests';
import { japaneseRatio, foreignScriptChars, parseSSE } from './lib/checks';

vi.mock('@/lib/ai', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/ai')>();
  const { recordingClient } = await import('./lib/recording-client');
  const { run } = await import('./lib/report');
  return { ...real, getAnthropic: async () => recordingClient(await real.getAnthropic(), run.recordCall) };
});

// verifyServiceToken reads TUTOR_SERVICE_TOKENS when it loads, so set it before importing the route.
process.env.TUTOR_SERVICE_TOKENS = 'eval-service-token';
const { POST } = await import('@/api/v1/chat.stream/route');

const FLOOR = 1;
run.init('chat.stream', FLOOR);
afterAll(() => run.write());

describe('chat.stream', () => {
  it.each(cases)('$case', async ({ case: caseId, message }) => {
    await evalCase(caseId, async () => {
      // No `retrieve`, so the route makes no knowledge search (no database needed).
      const res = await POST(serviceRequest('/api/v1/chat.stream', 'eval-service-token', {
        conversationId: `eval-${caseId}`, studentId: 'eval-student', courseId: 'eval-course', message,
      }));
      if (res.status !== 200) return [`HTTP ${res.status}`];
      const events = parseSSE(await res.text());
      // The recording client logs the call when finalMessage() resolves, which can land just after the
      // stream closes; give it one tick so the call checks see it.
      await new Promise((r) => setTimeout(r, 50));

      const out: string[] = [];
      const tokens = events.filter((e) => e.event === 'token');
      if (tokens.length === 0) out.push('no token events');
      if (events.some((e) => e.event === 'error')) out.push(`error event: ${JSON.stringify(events.find((e) => e.event === 'error')?.data)}`);
      const doneAt = events.findIndex((e) => e.event === 'done');
      if (doneAt !== events.length - 1) out.push(doneAt < 0 ? 'no done event' : 'events after done');
      const text = tokens.map((e) => (e.data as { text: string }).text).join('');
      run.note(text);
      const ja = japaneseRatio(text);
      if (ja < 0.5) out.push(`only ${Math.round(ja * 100)}% Japanese letters`);
      const stray = foreignScriptChars(text);
      if (stray.length) out.push(`characters from another script: ${stray.join('')}`);
      return out;
    });
  });

  it(`meets the floor of ${FLOOR}/${cases.length}`, () => {
    expect(run.passed(), run.failureSummary()).toBeGreaterThanOrEqual(FLOOR);
  });
});
