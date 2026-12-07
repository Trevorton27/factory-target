import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const getSessionUserId = vi.fn<(req: Request) => Promise<string | null>>();
vi.mock('@/lib/session', () => ({ getSessionUserId }));

const findMany = vi.fn().mockResolvedValue([]);
const challengeFindUnique = vi.fn();
vi.mock('@/lib/server-db', () => ({
  prisma: {
    challenge: { findUnique: challengeFindUnique },
    progress: { findMany, findUnique: vi.fn(), upsert: vi.fn() },
    attempt: { findMany, create: vi.fn() },
    concept: { upsert: vi.fn() },
    task: { findFirst: vi.fn() },
  },
}));

const getAnthropic = vi.fn();
vi.mock('@/lib/ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ai')>()),
  getAnthropic,
}));

const mastery = await import('./mastery/route');
const progress = await import('./progress/route');
const attempts = await import('./attempts/route');
const tasksNext = await import('./tasks/next/route');
const hint = await import('./v1/challenges/[slug]/hint/route');
const tryAgain = await import('./v1/challenges/[slug]/try-again/route');
const tutor = await import('./tutor/route');
const slug = { params: Promise.resolve({ slug: 'headings-101' }) };

const get = (path: string) => new NextRequest(`http://localhost${path}`);
const post = (path: string, body: unknown) =>
  new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

beforeEach(() => {
  getSessionUserId.mockReset();
  findMany.mockClear();
  challengeFindUnique.mockReset();
  getAnthropic.mockReset();
});

describe('user-scoped API routes without a session', () => {
  beforeEach(() => getSessionUserId.mockResolvedValue(null));

  it.each([
    ['GET /api/mastery', () => mastery.GET(get('/api/mastery?userId=victim'))],
    ['POST /api/mastery', () => mastery.POST(post('/api/mastery', { userId: 'victim', tags: ['html'], result: 'pass' }))],
    ['GET /api/progress', () => progress.GET(get('/api/progress'))],
    ['GET /api/attempts', () => attempts.GET(get('/api/attempts'))],
    ['POST /api/attempts', () => attempts.POST(post('/api/attempts', { taskId: 't1', code: {}, passed: true }))],
    ['POST /api/tasks/next', () => tasksNext.POST(post('/api/tasks/next', { userId: 'victim' }))],
  ])('%s returns 401', async (_name, call) => {
    const res = await call();
    expect(res.status).toBe(401);
    expect(findMany).not.toHaveBeenCalled();
  });
});

describe('GET /api/mastery with a session', () => {
  it('reads progress for the session user, ignoring a userId query param', async () => {
    getSessionUserId.mockResolvedValue('user-123');
    const res = await mastery.GET(get('/api/mastery?userId=victim'));
    expect(res.status).toBe(200);
    expect(findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { userId: 'user-123' } }));
    expect((await res.json()).userId).toBe('user-123');
  });
});

describe('AI routes without a session', () => {
  beforeEach(() => getSessionUserId.mockResolvedValue(null));

  it.each([
    ['POST /api/v1/challenges/[slug]/hint', () => hint.POST(post('/api/v1/challenges/headings-101/hint', { files: {}, level: 1 }), slug)],
    ['POST /api/v1/challenges/[slug]/try-again', () => tryAgain.POST(post('/api/v1/challenges/headings-101/try-again', { difficulty: 'same' }), slug)],
    ['POST /api/tutor', () => tutor.POST(post('/api/tutor', { userText: 'help', context: {} }))],
  ])('%s returns a JSON 401 before any DB or model call', async (_name, call) => {
    const res = await call();

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
    expect(challengeFindUnique).not.toHaveBeenCalled();
    expect(getAnthropic).not.toHaveBeenCalled();
  });
});
