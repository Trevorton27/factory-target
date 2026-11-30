import { describe, it, expect } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from './route';

const HTML = '<!DOCTYPE html><html><body><h1 id="title">Hello</h1></body></html>';

const evalRequest = (body: unknown) =>
  POST(
    new NextRequest('http://localhost/api/eval', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );

describe('POST /api/eval', () => {
  it('returns 400 when task or files are missing', async () => {
    const res = await evalRequest({ files: { 'index.html': HTML } });
    expect(res.status).toBe(400);
  });

  it('passes an old-format boolean expression test', async () => {
    const res = await evalRequest({
      task: { tests: [{ id: 't1', code: "document.getElementById('title') !== null" }] },
      files: { 'index.html': HTML },
    });
    const body = await res.json();
    expect(body.passed).toBe(true);
    expect(body.passedIds).toEqual(['t1']);
  });

  it('passes a new-format test that returns { passed }', async () => {
    const res = await evalRequest({
      task: {
        tests: [{ id: 't1', code: "return { passed: document.querySelector('h1').textContent === 'Hello' }" }],
      },
      files: { 'index.html': HTML },
    });
    expect((await res.json()).passedIds).toEqual(['t1']);
  });

  it('fails a test and uses its failureMessage', async () => {
    const res = await evalRequest({
      task: {
        tests: [{ id: 't1', code: "document.querySelector('button') !== null", failureMessage: 'Add a button' }],
      },
      files: { 'index.html': HTML },
    });
    const body = await res.json();
    expect(body.passed).toBe(false);
    expect(body.failedIds).toEqual(['t1']);
    expect(body.messages.t1).toBe('Add a button');
  });

  it('marks a test as failed when its code throws', async () => {
    const res = await evalRequest({
      task: { tests: [{ id: 't1', code: "document.querySelector('nope').textContent === 'x'" }] },
      files: { 'index.html': HTML },
    });
    const body = await res.json();
    expect(body.passed).toBe(false);
    expect(body.failedIds).toContain('t1');
  });
});
