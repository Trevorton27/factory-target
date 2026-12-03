// Every route that calls a model must use the shared AI Gateway client from
// @/lib/ai and one of the vmc/ aliases. The model API is the mocked boundary;
// the routes and @aict/services run for real.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const create = vi.fn();
const getAnthropic = vi.fn(async () => ({ messages: { create } }));
vi.mock('@/lib/ai', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/ai')>()),
  getAnthropic,
}));

const variants = await import('./variants/route');

const post = (path: string, body: unknown) =>
  new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const textReply = (text: string) => ({ content: [{ type: 'text', text }] });

beforeEach(() => {
  create.mockReset();
  getAnthropic.mockClear();
});

describe('POST /api/variants', () => {
  it('generates the variant through the gateway client with the fast alias', async () => {
    create.mockResolvedValue(
      textReply(JSON.stringify({ theme: 'space', title: 'Space heading', description: 'd' })),
    );

    const res = await variants.POST(post('/api/variants', { task_id: 'html-001', seed: 's1' }));

    expect(res.status).toBe(200);
    expect(getAnthropic).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toMatchObject({ model: 'vmc/tutor-fast' });
    expect((await res.json()).variant).toMatchObject({ seed: 's1', theme: 'space', title: 'Space heading' });
  });
});
