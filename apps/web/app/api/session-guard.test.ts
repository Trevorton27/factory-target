import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const getSessionUserId = vi.fn<(req: Request) => Promise<string | null>>();
vi.mock('@/lib/session', () => ({ getSessionUserId }));

const findMany = vi.fn().mockResolvedValue([]);
vi.mock('@/lib/server-db', () => ({
  prisma: {
    progress: { findMany, findUnique: vi.fn(), upsert: vi.fn() },
    attempt: { findMany, create: vi.fn() },
    concept: { upsert: vi.fn() },
    task: { findFirst: vi.fn() },
  },
}));

const mastery = await import('./mastery/route');
const progress = await import('./progress/route');
const attempts = await import('./attempts/route');
const tasksNext = await import('./tasks/next/route');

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
