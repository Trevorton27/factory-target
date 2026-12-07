// LMS service-token routes must reject a missing or wrong X-LMS-Service-Token
// with a JSON 401 before doing any work. The model client, knowledge search
// and code runner are the mocked boundaries; the routes run for real.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const getAnthropic = vi.fn();
vi.mock('@/lib/ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ai')>()),
  getAnthropic,
}));

const searchKnowledge = vi.fn();
vi.mock('@/lib/rag', () => ({ searchKnowledge }));

const fetchMock = vi.fn();
vi.stubGlobal('fetch', fetchMock);

// Both read at module load / call time; set before importing routes.
process.env.TUTOR_SERVICE_TOKENS = 'test-service-token';
process.env.RUNNER_URL = 'http://runner.invalid';

const quiz = await import('./v1/tools/make_quiz/route');
const grade = await import('./v1/tools/grade_submission/route');
const runCode = await import('./v1/tools/run_code/route');
const search = await import('./v1/knowledge/search/route');
const chat = await import('./v1/chat.stream/route');

const post = (path: string, token: string | undefined, body: unknown = {}) =>
  new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { 'X-LMS-Service-Token': token } : {}),
    },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  getAnthropic.mockReset();
  searchKnowledge.mockReset();
  fetchMock.mockReset();
});

const routes = [
  ['make_quiz', (t?: string) => quiz.POST(post('/api/v1/tools/make_quiz', t, { topic: 'HTML' }))],
  ['grade_submission', (t?: string) => grade.POST(post('/api/v1/tools/grade_submission', t, { rubricId: 'r1' }))],
  ['run_code', (t?: string) => runCode.POST(post('/api/v1/tools/run_code', t, { code: '1' }))],
  ['knowledge/search', (t?: string) => search.POST(post('/api/v1/knowledge/search', t, { courseId: 'c1', query: 'h1' }))],
] as const;

describe('service-token routes without a valid token', () => {
  it.each(routes.flatMap(([name, call]) => [
    [name, 'no header', () => call(undefined)],
    [name, 'a wrong token', () => call('wrong-token')],
  ] as const))('%s with %s returns a JSON 401 and does no work', async (_name, _case, call) => {
    const res = await call();

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
    expect(getAnthropic).not.toHaveBeenCalled();
    expect(searchKnowledge).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('chat.stream with a wrong token returns 401 and does not call the model', async () => {
    const res = await chat.POST(post('/api/v1/chat.stream', 'wrong-token', { message: 'こんにちは' }));

    expect(res.status).toBe(401);
    expect(getAnthropic).not.toHaveBeenCalled();
  });
});
