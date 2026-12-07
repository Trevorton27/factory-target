import { describe, it, expect } from 'vitest';
import { isTutorResponse } from '@aict/services';
import { TUTOR_SCHEMA, toTutorResponse, MASTER_PROMPT, type ModelTutorReply } from './schema';

const SUPPORTED = new Set(['type', 'enum', 'const', 'anyOf', 'properties', 'items', 'required', 'additionalProperties']);

type Node = Record<string, unknown>;
function walk(node: unknown, visit: (n: Node, path: string) => void, path = '$') {
  if (!node || typeof node !== 'object') return;
  const n = node as Node;
  visit(n, path);
  for (const [k, v] of Object.entries(n.properties ?? {})) walk(v, visit, `${path}.${k}`);
  if (n.items) walk(n.items, visit, `${path}[]`);
  ((n.anyOf as unknown[]) ?? []).forEach((v, i) => walk(v, visit, `${path}|${i}`));
}

describe('TUTOR_SCHEMA', () => {
  it('closes every object and requires all of its properties', () => {
    const problems: string[] = [];
    walk(TUTOR_SCHEMA, (n, path) => {
      if (n.type !== 'object') return;
      if (n.additionalProperties !== false) problems.push(`${path}: additionalProperties is not false`);
      const keys = Object.keys((n.properties as Node) ?? {}).sort();
      if (JSON.stringify([...((n.required as string[]) ?? [])].sort()) !== JSON.stringify(keys)) problems.push(`${path}: required != properties`);
    });
    expect(problems).toEqual([]);
  });

  it('uses only documented structured-output keywords', () => {
    const used = new Set<string>();
    walk(TUTOR_SCHEMA, (n) => Object.keys(n).forEach((k) => used.add(k)));
    expect([...used].filter((k) => !SUPPORTED.has(k))).toEqual([]);
  });

  it('has one action variant per orchestrator Action type', () => {
    const actions = (TUTOR_SCHEMA.properties as Node).actions as Node;
    const types = ((actions.items as Node).anyOf as Node[]).map((v) => ((v.properties as Node).type as Node).const).sort();
    expect(types).toEqual(['load_task', 'open_path', 'pick_next_task', 'reveal_solution', 'run', 'run_tests', 'update_mastery', 'write_files']);
  });
});

describe('toTutorResponse', () => {
  const reply: ModelTutorReply = {
    ui_messages: [{ type: 'assistant', text: '見出しから始めましょう。' }],
    hint: null,
    actions: [
      { type: 'write_files', files: [{ path: 'index.html', content: '<h1>x</h1>' }, { path: 'style.css', content: 'h1{}' }] },
      { type: 'run_tests' },
      { type: 'update_mastery', concept_tags: ['html-headings'], result: 'fail' },
    ],
  };

  it('turns write_files into the files map runActions expects and drops a null hint', () => {
    const res = toTutorResponse(reply);
    expect(res).toEqual({
      ui_messages: [{ type: 'assistant', text: '見出しから始めましょう。' }],
      actions: [
        { type: 'write_files', files: { 'index.html': '<h1>x</h1>', 'style.css': 'h1{}' } },
        { type: 'run_tests' },
        { type: 'update_mastery', concept_tags: ['html-headings'], result: 'fail' },
      ],
    });
    expect(isTutorResponse(res)).toBe(true);
  });

  it('keeps a hint when one is given', () => {
    expect(toTutorResponse({ ...reply, hint: { level: 2, concept_tag: null }, actions: [] }).hint).toEqual({ level: 2, concept_tag: null });
  });
});

describe('MASTER_PROMPT', () => {
  it('describes write_files the way the schema does', () => {
    expect(MASTER_PROMPT).toContain('"files": [{"path": "index.html", "content": "..."}]');
    expect(MASTER_PROMPT).not.toContain('{"path": "code"}');
  });
});
