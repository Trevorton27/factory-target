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

const findUnique = vi.fn();
vi.mock('@/lib/server-db', () => ({ prisma: { challenge: { findUnique } } }));

// hint, try-again and tutor require a session; these tests run as a signed-in user.
vi.mock('@/lib/session', () => ({ getSessionUserId: vi.fn(async () => 'user-1') }));

// verifyServiceToken reads TUTOR_SERVICE_TOKENS when @/lib/auth loads, so set it before importing routes.
process.env.TUTOR_SERVICE_TOKENS = 'test-service-token';

const variants = await import('./variants/route');
const grade = await import('./v1/tools/grade_submission/route');
const quiz = await import('./v1/tools/make_quiz/route');
const chat = await import('./v1/chat.stream/route');
const hint = await import('./v1/challenges/[slug]/hint/route');
const tryAgain = await import('./v1/challenges/[slug]/try-again/route');
const tutor = await import('./tutor/route');

const challenge = {
  title: 'Headings 101',
  objective: 'Use h1 and h2',
  passCriteria: 'one h1, two h2',
  starter: { html: '<h1></h1>' },
  tests: [{ id: 't1' }],
  paramsSchema: null,
  hintTemplates: [{ level: 1, text: 'Look at heading tags' }],
};
const slug = { params: Promise.resolve({ slug: 'headings-101' }) };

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
  findUnique.mockReset().mockResolvedValue(challenge);
});

// Live replies at effort low with the cap lifted (2026-12-03, 3 runs each):
// hint 299-320 output tokens, try-again 773-1193 (up to 594 thinking), tutor 291-399.
describe('fast routes go through the gateway client with low effort', () => {
  it.each([
    ['hint', () => hint.POST(new Request('http://localhost/x', { method: 'POST', body: JSON.stringify({ files: { html: '<h1>Hi</h1>' }, lastTestResult: { passed: false }, level: 1 }) }), slug), 640],
    ['try-again', () => tryAgain.POST(new Request('http://localhost/x', { method: 'POST', body: JSON.stringify({}) }), slug), 2400],
    ['tutor', () => tutor.POST(post('/api/tutor', { userText: "I'm stuck", context: { task: { id: 'html-001' } } })), 800],
  ])('%s uses vmc/tutor-fast, effort low, no temperature, and room for measured replies', async (_name, call, minTokens) => {
    create.mockResolvedValue(textReply('{"ui_messages":[{"type":"assistant","text":"ok"}]}'));

    const res = await call();

    expect(res.status).toBe(200);
    expect(getAnthropic).toHaveBeenCalledTimes(1);
    const body = create.mock.calls[0][0];
    expect(body.model).toBe('vmc/tutor-fast');
    expect(body.output_config.effort).toBe('low');
    expect(body).not.toHaveProperty('temperature');
    expect(body.max_tokens).toBeGreaterThanOrEqual(minTokens);
  });

  // Evals (#11): 3 of 10 live tutor replies were prose, not JSON, so learners got the fallback.
  it('tutor constrains the reply with the tutor schema', async () => {
    const { TUTOR_SCHEMA } = await import('./tutor/schema');
    create.mockResolvedValue(textReply('{"ui_messages":[{"type":"assistant","text":"ok"}],"hint":null,"actions":[]}'));

    await tutor.POST(post('/api/tutor', { userText: 'h1とは？', context: { task: { id: 'html-001' } } }));

    expect(create.mock.calls[0][0].output_config).toEqual({ effort: 'low', format: { type: 'json_schema', schema: TUTOR_SCHEMA } });
  });

  it('tutor parses only the text after a thinking block and returns files as a map', async () => {
    create.mockResolvedValue({
      content: [
        { type: 'thinking', thinking: '', signature: 's' },
        { type: 'text', text: JSON.stringify({
          ui_messages: [{ type: 'assistant', text: '見出しを追加します。' }],
          hint: { level: 1, concept_tag: 'html-headings' },
          actions: [{ type: 'write_files', files: [{ path: 'index.html', content: '<h1>x</h1>' }] }, { type: 'run_tests' }],
        }) },
      ],
      stop_reason: 'end_turn',
    });

    const res = await tutor.POST(post('/api/tutor', { userText: '見出しを追加して', context: { task: { id: 'html-001' } } }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      ui_messages: [{ type: 'assistant', text: '見出しを追加します。' }],
      hint: { level: 1, concept_tag: 'html-headings' },
      actions: [{ type: 'write_files', files: { 'index.html': '<h1>x</h1>' } }, { type: 'run_tests' }],
    });
  });

  it('tutor falls back and warns with the stop reason when the reply does not parse', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    create.mockResolvedValue({ content: [{ type: 'text', text: 'こちらは散文の回答です' }], stop_reason: 'max_tokens' });

    const res = await tutor.POST(post('/api/tutor', { userText: 'x', context: { task: { id: 'html-001' } } }));

    expect((await res.json()).ui_messages[0].text).toMatch(/^I had trouble formatting my response/);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('max_tokens'));
    warn.mockRestore();
  });

  // Live try-again replies were ```json-fenced 3 of 3 times, so JSON.parse failed.
  it('try-again constrains the reply to title and starter with a strict schema', async () => {
    create.mockResolvedValue(textReply('{"title":"t","starter":{"html":"","css":"","js":""}}'));

    await tryAgain.POST(new Request('http://localhost/x', { method: 'POST', body: JSON.stringify({}) }), slug);

    const format = create.mock.calls[0][0].output_config.format;
    expect(format.type).toBe('json_schema');
    expect(format.schema).toMatchObject({ type: 'object', additionalProperties: false, required: ['title', 'starter'] });
    expect(format.schema.properties).not.toHaveProperty('tests');
    expect(format.schema.properties.starter).toMatchObject({ additionalProperties: false, required: ['html', 'css', 'js'] });
  });

  it('try-again keeps the original tests and replaces only non-empty starter files', async () => {
    create.mockResolvedValue({
      content: [
        { type: 'thinking', thinking: '', signature: 's' },
        { type: 'text', text: JSON.stringify({ title: 'Headings 101 (Variant)', starter: { html: '<h1>Ship log</h1>', css: '', js: '' } }) },
      ],
    });

    const res = await tryAgain.POST(new Request('http://localhost/x', { method: 'POST', body: JSON.stringify({}) }), slug);
    const json = await res.json();

    expect(json.title).toBe('Headings 101 (Variant)');
    expect(json.tests).toEqual(challenge.tests);
    expect(json.starter).toEqual({ html: '<h1>Ship log</h1>' });
    expect(json.objective).toBe(challenge.objective);
  });

  it('try-again keeps an original starter file the model left empty, even an empty one', async () => {
    findUnique.mockResolvedValue({ ...challenge, starter: { html: '<h1></h1>', css: '' } });
    create.mockResolvedValue(textReply(JSON.stringify({ title: 'V', starter: { html: '<h1>Log</h1>', css: '', js: '' } })));

    const res = await tryAgain.POST(new Request('http://localhost/x', { method: 'POST', body: JSON.stringify({}) }), slug);

    expect((await res.json()).starter).toEqual({ html: '<h1>Log</h1>', css: '' });
  });

  it('hint reads the answer from text blocks after a thinking block', async () => {
    create.mockResolvedValue({
      content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: 'h1 と h2 を確認しましょう' }],
    });

    const res = await hint.POST(new Request('http://localhost/x', { method: 'POST', body: JSON.stringify({ level: 1 }) }), slug);

    expect((await res.json()).hintText).toBe('h1 と h2 を確認しましょう');
  });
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

const servicePost = (path: string, body: unknown) =>
  new NextRequest(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-LMS-Service-Token': 'test-service-token' },
    body: JSON.stringify(body),
  });

// Live replies at Sonnet 5.5's default effort with the cap lifted (2026-12-03, 3 runs each):
// grade_submission 758-896 output tokens, make_quiz 1304-1622, chat.stream 1414-1525.
describe('smart routes go through the gateway client', () => {
  it.each([
    ['grade_submission', () => grade.POST(servicePost('/api/v1/tools/grade_submission', { rubricId: 'r1', code: '<h1>x</h1>', rubricText: 'h1' })), 1800, 'grading'],
    ['make_quiz', () => quiz.POST(servicePost('/api/v1/tools/make_quiz', { topic: 'HTML見出し' })), 3250, 'quiz'],
  ])('%s uses vmc/tutor-smart with room for measured replies', async (_name, call, minTokens, key) => {
    create.mockResolvedValue({
      content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: '採点結果です' }],
    });

    const res = await call();

    expect(res.status).toBe(200);
    expect(getAnthropic).toHaveBeenCalledTimes(1);
    const body = create.mock.calls[0][0];
    expect(body.model).toBe('vmc/tutor-smart');
    expect(body.max_tokens).toBeGreaterThanOrEqual(minTokens);
    expect(body).not.toHaveProperty('temperature');
    expect((await res.json())[key]).toBe('採点結果です');
  });

  it('chat.stream streams token events then done, on vmc/tutor-smart with room for measured replies', async () => {
    const handlers: Record<string, (arg?: unknown) => Promise<void> | void> = {};
    const stream = vi.fn(() => {
      const s = {
        on(event: string, fn: (arg?: unknown) => Promise<void> | void) { handlers[event] = fn; return s; },
        async finalMessage() {
          await handlers.text?.('こんにちは');
          await handlers.text?.('、h2です');
          await handlers.message?.({ content: [{ type: 'text', text: 'こんにちは、h2です' }] });
          await handlers.end?.();
          return {};
        },
      };
      return s;
    });
    getAnthropic.mockResolvedValueOnce({ messages: { create, stream } } as never);

    const res = await chat.POST(servicePost('/api/v1/chat.stream', { studentId: 's1', courseId: 'c1', message: 'h2とh3の違いは？' }));
    const body = await res.text();

    expect(res.headers.get('Content-Type')).toBe('text/event-stream');
    expect(stream).toHaveBeenCalledTimes(1);
    const params = (stream.mock.calls[0] as unknown[])[0] as { model: string; max_tokens: number };
    expect(params.model).toBe('vmc/tutor-smart');
    expect(params.max_tokens).toBeGreaterThanOrEqual(3050);
    expect(body).toContain('event: token\ndata: {"text":"こんにちは"}');
    expect(body.indexOf('event: done')).toBeGreaterThan(body.lastIndexOf('event: token'));
  });
});
