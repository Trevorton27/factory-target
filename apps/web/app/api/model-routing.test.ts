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

  // Haiku 5.5 thinks by default and spent 331-700 of the 700 max_tokens on it
  // in live calls, truncating the JSON. Low effort keeps thinking short.
  it('asks the fast model for low effort and sends no sampling parameters', async () => {
    create.mockResolvedValue(textReply(JSON.stringify({ theme: 'space', title: 't', description: 'd' })));

    await variants.POST(post('/api/variants', { task_id: 'html-001', seed: 's4' }));

    const body = create.mock.calls[0][0];
    expect(body.output_config.effort).toBe('low');
    expect(body).not.toHaveProperty('temperature');
    // Complete live replies at low effort measured 785-846 output tokens
    // (230-301 of them thinking); keep at least 2x that as headroom.
    expect(body.max_tokens).toBeGreaterThanOrEqual(2000);
  });

  // A Preview reply failed JSON.parse without hitting max_tokens (fenced JSON
  // was seen in live replies). Structured output makes the reply schema-valid.
  it('constrains the reply with a strict JSON schema', async () => {
    create.mockResolvedValue(textReply(JSON.stringify({ theme: 'space', title: 't', description: 'd' })));

    await variants.POST(post('/api/variants', { task_id: 'html-001', seed: 's5' }));

    const format = create.mock.calls[0][0].output_config.format;
    expect(format.type).toBe('json_schema');
    expect(format.schema).toMatchObject({
      type: 'object',
      additionalProperties: false,
      required: ['theme', 'title', 'description', 'scaffold_overrides', 'additional_hints'],
    });
    const overrides = format.schema.properties.scaffold_overrides;
    expect(overrides.type).toBe('array');
    expect(overrides.items).toMatchObject({ additionalProperties: false, required: ['filename', 'content'] });
    expect(format.schema.properties.additional_hints.items.additionalProperties).toBe(false);
  });

  it('turns the schema-shaped scaffold_overrides array back into a filename map', async () => {
    create.mockResolvedValue(
      textReply(
        JSON.stringify({
          theme: 'space',
          title: 'Mission Log',
          description: 'd',
          scaffold_overrides: [
            { filename: 'index.html', content: '<!-- mission log -->' },
            { filename: 'style.css', content: '/* stars */' },
          ],
          additional_hints: [{ level: 1, text: 'Use h1' }],
        }),
      ),
    );

    const res = await variants.POST(post('/api/variants', { task_id: 'html-001', seed: 's6' }));
    const json = await res.json();

    expect(json.variant.scaffold_overrides).toEqual({ 'index.html': '<!-- mission log -->', 'style.css': '/* stars */' });
    expect(json.task.scaffold).toMatchObject({ 'index.html': '<!-- mission log -->', 'style.css': '/* stars */' });
    expect(json.variant.additional_hints).toEqual([{ level: 1, text: 'Use h1' }]);
  });

  // Regression: Haiku 5.5 always thinks, so the reply starts with a thinking
  // block (empty text when display is omitted) and the answer follows it.
  // Shape captured from a live vmc/tutor-fast call on 2026-12-03.
  it('reads the answer from the text block that follows a thinking block', async () => {
    create.mockResolvedValue({
      stop_reason: 'end_turn',
      content: [
        { type: 'thinking', thinking: '', signature: 'sig' },
        { type: 'text', text: JSON.stringify({ theme: 'mars', title: 'Greenhouse Logbook', description: 'd' }) },
      ],
    });

    const res = await variants.POST(post('/api/variants', { task_id: 'html-001', seed: 's2' }));

    expect(res.status).toBe(200);
    expect((await res.json()).variant).toMatchObject({ theme: 'mars', title: 'Greenhouse Logbook' });
  });

  it('falls back to the original task and logs a warning when the reply was cut off at max_tokens', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    create.mockResolvedValue({
      stop_reason: 'max_tokens',
      content: [
        { type: 'thinking', thinking: '', signature: 'sig' },
        { type: 'text', text: '{"theme": "mars", "title": "Greenhouse Logbook", "descr' },
      ],
    });

    const res = await variants.POST(post('/api/variants', { task_id: 'html-001', seed: 's3' }));

    expect(res.status).toBe(200);
    expect((await res.json()).variant).toMatchObject({ theme: 'original' });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('max_tokens'));
    warn.mockRestore();
  });
});
