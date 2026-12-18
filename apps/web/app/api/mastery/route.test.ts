import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const getSessionUserId = vi.fn<(req: Request) => Promise<string | null>>();
vi.mock('@/lib/session', () => ({ getSessionUserId }));

type ProgressWhere = { userId_conceptId: { userId: string; conceptId: string } };
type ProgressUpsertArgs = {
  where: ProgressWhere;
  update: { mastery: number; attempts: unknown; successes: unknown; lastAttemptAt: Date };
  create: {
    userId: string;
    conceptId: string;
    mastery: number;
    attempts: number;
    successes: number;
    lastAttemptAt: Date;
  };
};

// Stored mastery per concept id, standing in for the Progress table.
const stored = new Map<string, number>();

const conceptUpsert = vi.fn(async ({ where }: { where: { name: string } }) => ({
  id: `concept-${where.name}`,
  name: where.name,
}));
const progressFindUnique = vi.fn(async ({ where }: { where: ProgressWhere }) => {
  const mastery = stored.get(where.userId_conceptId.conceptId);
  return mastery === undefined ? null : { mastery };
});
// Like Prisma: an existing row takes `update`, a missing one takes `create`.
const progressUpsert = vi.fn(async ({ where, update, create }: ProgressUpsertArgs) => {
  const { conceptId } = where.userId_conceptId;
  const mastery = stored.has(conceptId) ? update.mastery : create.mastery;
  stored.set(conceptId, mastery);
  return { mastery };
});
vi.mock('@/lib/server-db', () => ({
  prisma: {
    concept: { upsert: conceptUpsert },
    progress: { findUnique: progressFindUnique, upsert: progressUpsert },
  },
}));

const { POST } = await import('./route');

const USER = 'user-123';
const CONCEPT = 'flexbox';
const CONCEPT_ID = `concept-${CONCEPT}`;

async function attempt(result: 'pass' | 'fail', tags: string[] = [CONCEPT]) {
  const res = await POST(
    new NextRequest('http://localhost/api/mastery', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tags, result }),
    })
  );
  return { status: res.status, body: await res.json() };
}

const lastUpsert = () => progressUpsert.mock.calls.at(-1)![0];

beforeEach(() => {
  stored.clear();
  conceptUpsert.mockClear();
  progressFindUnique.mockClear();
  progressUpsert.mockClear();
  getSessionUserId.mockReset();
  getSessionUserId.mockResolvedValue(USER);
});

describe('POST /api/mastery score range', () => {
  it.each([
    // [case, stored mastery, result, expected new mastery]
    ['a fail in the middle of the range moves down by 16', 800, 'fail', 784],
    ['a pass in the middle of the range moves up by 16', 800, 'pass', 816],
    ['a fail just above the floor stops at 600', 610, 'fail', 600],
    ['a fail exactly 16 above the floor lands on 600', 616, 'fail', 600],
    ['a fail at the floor stays at 600', 600, 'fail', 600],
    ['a pass at the floor moves up by 16', 600, 'pass', 616],
    ['a pass just below the ceiling stops at 1800', 1790, 'pass', 1800],
    ['a pass exactly 16 below the ceiling lands on 1800', 1784, 'pass', 1800],
    ['a pass at the ceiling stays at 1800', 1800, 'pass', 1800],
    ['a fail at the ceiling moves down by 16', 1800, 'fail', 1784],
  ] as const)('%s', async (_case, current, result, expected) => {
    stored.set(CONCEPT_ID, current);

    const { status, body } = await attempt(result);

    expect(status).toBe(200);
    // Both branches of the upsert carry the same in-range score.
    expect(lastUpsert().update.mastery).toBe(expected);
    expect(lastUpsert().create.mastery).toBe(expected);
    expect(body).toEqual({
      ok: true,
      updates: [
        { concept: CONCEPT, oldMastery: current, newMastery: expected, change: expected - current },
      ],
    });
  });

  it('keeps repeated fails at the floor: 610 -> 600 -> 600 -> 600', async () => {
    stored.set(CONCEPT_ID, 610);

    const scores = [];
    for (let i = 0; i < 3; i++) {
      scores.push((await attempt('fail')).body.updates[0].newMastery);
    }

    expect(scores).toEqual([600, 600, 600]);
    expect(stored.get(CONCEPT_ID)).toBe(600);
  });

  it('keeps repeated passes at the ceiling: 1790 -> 1800 -> 1800 -> 1800', async () => {
    stored.set(CONCEPT_ID, 1790);

    const scores = [];
    for (let i = 0; i < 3; i++) {
      scores.push((await attempt('pass')).body.updates[0].newMastery);
    }

    expect(scores).toEqual([1800, 1800, 1800]);
    expect(stored.get(CONCEPT_ID)).toBe(1800);
  });

  it.each([
    // [case, stored mastery, result, expected new mastery]
    ['a stored 0 that fails', 0, 'fail', 600],
    ['a stored 0 that passes', 0, 'pass', 600],
    ['a stored score below the floor that fails', 584, 'fail', 600],
    ['a stored score below the floor that passes', 590, 'pass', 606],
    ['a stored score above the ceiling that passes', 1806, 'pass', 1800],
    ['a stored score above the ceiling that fails', 1810, 'fail', 1794],
    ['a stored score far above the ceiling that fails', 2000, 'fail', 1800],
  ] as const)('brings %s back inside the range', async (_case, current, result, expected) => {
    stored.set(CONCEPT_ID, current);

    const { body } = await attempt(result);

    expect(lastUpsert().update.mastery).toBe(expected);
    expect(lastUpsert().create.mastery).toBe(expected);
    // The stored value is reported as the old score, not replaced by the 800 default.
    expect(body.updates).toEqual([
      { concept: CONCEPT, oldMastery: current, newMastery: expected, change: expected - current },
    ]);
  });
});

describe('POST /api/mastery progress records', () => {
  it.each([
    ['pass', 816, 1],
    ['fail', 784, 0],
  ] as const)('starts a learner with no progress at 800 on a %s', async (result, expected, successes) => {
    const { status, body } = await attempt(result);

    expect(status).toBe(200);
    expect(progressFindUnique).toHaveBeenCalledWith({
      where: { userId_conceptId: { userId: USER, conceptId: CONCEPT_ID } },
    });
    expect(lastUpsert().where).toEqual({ userId_conceptId: { userId: USER, conceptId: CONCEPT_ID } });
    expect(lastUpsert().create).toEqual({
      userId: USER,
      conceptId: CONCEPT_ID,
      mastery: expected,
      attempts: 1,
      successes,
      lastAttemptAt: expect.any(Date),
    });
    expect(stored.get(CONCEPT_ID)).toBe(expected);
    expect(body.updates).toEqual([
      { concept: CONCEPT, oldMastery: 800, newMastery: expected, change: expected - 800 },
    ]);
  });

  it('increments attempts and successes on a pass', async () => {
    stored.set(CONCEPT_ID, 1000);

    await attempt('pass');

    expect(lastUpsert().update).toEqual({
      mastery: 1016,
      attempts: { increment: 1 },
      successes: { increment: 1 },
      lastAttemptAt: expect.any(Date),
    });
  });

  it('increments attempts but not successes on a fail', async () => {
    stored.set(CONCEPT_ID, 1000);

    await attempt('fail');

    expect(lastUpsert().update).toEqual({
      mastery: 984,
      attempts: { increment: 1 },
      successes: undefined,
      lastAttemptAt: expect.any(Date),
    });
  });

  it('scores every tagged concept independently', async () => {
    stored.set('concept-grid', 605);
    stored.set('concept-flexbox', 900);

    const { body } = await attempt('fail', ['grid', 'flexbox', 'selectors']);

    expect(progressUpsert).toHaveBeenCalledTimes(3);
    expect(body.updates).toEqual([
      { concept: 'grid', oldMastery: 605, newMastery: 600, change: -5 },
      { concept: 'flexbox', oldMastery: 900, newMastery: 884, change: -16 },
      { concept: 'selectors', oldMastery: 800, newMastery: 784, change: -16 },
    ]);
  });
});
