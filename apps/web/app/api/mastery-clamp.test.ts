import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const getSessionUserId = vi.fn<(req: Request) => Promise<string | null>>();
vi.mock('@/lib/session', () => ({ getSessionUserId }));

type ProgressRow = { userId: string; conceptId: string; mastery: number; attempts: number; successes: number };
type ProgressKey = { userId_conceptId: { userId: string; conceptId: string } };
type Increment = { increment: number };
type UpsertArgs = {
  where: ProgressKey;
  update: { mastery: number; attempts: Increment; successes?: Increment; lastAttemptAt: Date };
  create: ProgressRow & { lastAttemptAt: Date };
};

// In-memory stand-in for the progress table, keyed by "userId:conceptId".
const rows = new Map<string, ProgressRow>();
const keyOf = ({ userId_conceptId: { userId, conceptId } }: ProgressKey) => `${userId}:${conceptId}`;

const conceptUpsert = vi.fn(async ({ where }: { where: { name: string } }) => ({
  id: `concept-${where.name}`,
  name: where.name,
}));
const progressFindUnique = vi.fn(async ({ where }: { where: ProgressKey }) => rows.get(keyOf(where)) ?? null);
const progressUpsert = vi.fn(async ({ where, update, create }: UpsertArgs) => {
  const existing = rows.get(keyOf(where));
  const row: ProgressRow = existing
    ? {
        ...existing,
        mastery: update.mastery,
        attempts: existing.attempts + update.attempts.increment,
        successes: existing.successes + (update.successes?.increment ?? 0),
      }
    : {
        userId: create.userId,
        conceptId: create.conceptId,
        mastery: create.mastery,
        attempts: create.attempts,
        successes: create.successes,
      };
  rows.set(keyOf(where), row);
  return row;
});

vi.mock('@/lib/server-db', () => ({
  prisma: {
    concept: { upsert: conceptUpsert },
    progress: { findUnique: progressFindUnique, upsert: progressUpsert, findMany: vi.fn() },
  },
}));

const { POST } = await import('./mastery/route');

const USER = 'user-123';
const CONCEPT = 'html';
const ROW_KEY = `${USER}:concept-${CONCEPT}`;

const seed = (mastery: number, attempts = 4, successes = 2) =>
  rows.set(ROW_KEY, { userId: USER, conceptId: `concept-${CONCEPT}`, mastery, attempts, successes });

const attempt = async (result: 'pass' | 'fail', tags: string[] = [CONCEPT]) => {
  const res = await POST(
    new NextRequest('http://localhost/api/mastery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tags, result }),
    }),
  );
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  rows.clear();
  conceptUpsert.mockClear();
  progressFindUnique.mockClear();
  progressUpsert.mockClear();
  getSessionUserId.mockReset();
  getSessionUserId.mockResolvedValue(USER);
});

describe('POST /api/mastery keeps mastery within 600-1800', () => {
  it.each([
    // [label, stored mastery, result, expected new mastery, expected change]
    ['610 fail stops at the floor', 610, 'fail', 600, -10],
    ['600 fail stays at the floor', 600, 'fail', 600, 0],
    ['1790 pass stops at the ceiling', 1790, 'pass', 1800, 10],
    ['1800 pass stays at the ceiling', 1800, 'pass', 1800, 0],
    ['800 fail moves down by 16', 800, 'fail', 784, -16],
    ['800 pass moves up by 16', 800, 'pass', 816, 16],
    ['600 pass moves inward by 16', 600, 'pass', 616, 16],
    ['1800 fail moves inward by 16', 1800, 'fail', 1784, -16],
    ['616 fail lands exactly on the floor', 616, 'fail', 600, -16],
    ['1784 pass lands exactly on the ceiling', 1784, 'pass', 1800, 16],
    ['594 (already below range) fail is pulled up to the floor', 594, 'fail', 600, 6],
    ['584 (already below range) pass is clamped after the delta', 584, 'pass', 600, 16],
    ['1806 (already above range) fail drops by 16 into range', 1806, 'fail', 1790, -16],
    ['1806 (already above range) pass is pulled down to the ceiling', 1806, 'pass', 1800, -6],
  ] as const)('%s', async (_label, stored, result, expected, change) => {
    seed(stored);

    const { status, body } = await attempt(result);

    expect(status).toBe(200);
    expect(body).toEqual({
      ok: true,
      updates: [{ concept: CONCEPT, oldMastery: stored, newMastery: expected, change }],
    });

    // The value written is the value reported, and it is inside the range.
    expect(progressUpsert).toHaveBeenCalledTimes(1);
    const written = progressUpsert.mock.calls[0][0];
    expect(written.update.mastery).toBe(expected);
    expect(written.create.mastery).toBe(expected);
    expect(rows.get(ROW_KEY)?.mastery).toBe(expected);
    expect(expected).toBeGreaterThanOrEqual(600);
    expect(expected).toBeLessThanOrEqual(1800);
  });

  it('repeated failures from 610 settle at 600 and never go below it', async () => {
    seed(610);

    const first = await attempt('fail');
    const second = await attempt('fail');
    const third = await attempt('fail');

    expect(first.body.updates).toEqual([{ concept: CONCEPT, oldMastery: 610, newMastery: 600, change: -10 }]);
    expect(second.body.updates).toEqual([{ concept: CONCEPT, oldMastery: 600, newMastery: 600, change: 0 }]);
    expect(third.body.updates).toEqual([{ concept: CONCEPT, oldMastery: 600, newMastery: 600, change: 0 }]);
    expect(progressUpsert.mock.calls.map(([args]) => args.update.mastery)).toEqual([600, 600, 600]);
  });

  it('repeated passes from 1790 settle at 1800 and never go above it', async () => {
    seed(1790);

    const first = await attempt('pass');
    const second = await attempt('pass');

    expect(first.body.updates).toEqual([{ concept: CONCEPT, oldMastery: 1790, newMastery: 1800, change: 10 }]);
    expect(second.body.updates).toEqual([{ concept: CONCEPT, oldMastery: 1800, newMastery: 1800, change: 0 }]);
    expect(progressUpsert.mock.calls.map(([args]) => args.update.mastery)).toEqual([1800, 1800]);
  });

  it('still counts attempts and successes when the score is clamped', async () => {
    seed(600, 4, 2);
    await attempt('fail');

    const failed = progressUpsert.mock.calls[0][0];
    expect(failed.update.attempts).toEqual({ increment: 1 });
    expect(failed.update.successes).toBeUndefined();
    expect(rows.get(ROW_KEY)).toMatchObject({ mastery: 600, attempts: 5, successes: 2 });

    seed(1800, 4, 2);
    await attempt('pass');

    const passed = progressUpsert.mock.calls[1][0];
    expect(passed.update.attempts).toEqual({ increment: 1 });
    expect(passed.update.successes).toEqual({ increment: 1 });
    expect(rows.get(ROW_KEY)).toMatchObject({ mastery: 1800, attempts: 5, successes: 3 });
  });

  it.each([
    ['fail', 784, -16, 0],
    ['pass', 816, 16, 1],
  ] as const)('new progress starts from 800 before a %s', async (result, expected, change, successes) => {
    const { status, body } = await attempt(result);

    expect(status).toBe(200);
    expect(body.updates).toEqual([{ concept: CONCEPT, oldMastery: 800, newMastery: expected, change }]);
    expect(progressUpsert.mock.calls[0][0].create).toMatchObject({
      userId: USER,
      conceptId: `concept-${CONCEPT}`,
      mastery: expected,
      attempts: 1,
      successes,
    });
    expect(rows.get(ROW_KEY)).toMatchObject({ mastery: expected, attempts: 1, successes });
  });

  it('clamps each tagged concept independently for the session user', async () => {
    rows.set(`${USER}:concept-css`, { userId: USER, conceptId: 'concept-css', mastery: 605, attempts: 1, successes: 0 });
    rows.set(`${USER}:concept-js`, { userId: USER, conceptId: 'concept-js', mastery: 1000, attempts: 1, successes: 0 });

    const { body } = await attempt('fail', ['css', 'js']);

    expect(body.updates).toEqual([
      { concept: 'css', oldMastery: 605, newMastery: 600, change: -5 },
      { concept: 'js', oldMastery: 1000, newMastery: 984, change: -16 },
    ]);
    expect(progressUpsert.mock.calls.map(([args]) => args.where.userId_conceptId)).toEqual([
      { userId: USER, conceptId: 'concept-css' },
      { userId: USER, conceptId: 'concept-js' },
    ]);
  });
});
