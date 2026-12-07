// Unit tests for the deterministic checks and fixtures used by the evals in
// apps/web/evals/. They run in `pnpm test`; the evals themselves don't.
import { describe, it, expect } from 'vitest';
import { japaneseRatio, foreignScriptChars, longestCodeBlock, containsNormalized, starterToFiles, parseSSE } from '../../evals/lib/checks';
import { challengeFixture, solutionFiles, changedSolutionFiles, tutorTask } from '../../evals/lib/fixtures';

describe('japaneseRatio', () => {
  it('is 1 for kana and kanji only', () => {
    expect(japaneseRatio('見出しタグを使います')).toBe(1);
  });
  it('is 0 for English only and for empty text', () => {
    expect(japaneseRatio('Use the h1 tag')).toBe(0);
    expect(japaneseRatio('')).toBe(0);
  });
  it('ignores fenced and inline code, which is never Japanese', () => {
    const quiz = '## 問題1\n次の出力は？\n```js\nconst result = [1, 2].reduce((acc, cur) => acc + cur);\nconsole.log(result);\n```\n- 答え: `undefined` が返る';
    expect(japaneseRatio(quiz)).toBe(1);
  });
  it('counts the long-vowel mark ー (Script=Common) as Japanese', () => {
    expect(japaneseRatio('コード')).toBe(1);
  });
  it('counts letters only, ignoring digits, spaces and punctuation', () => {
    // 4 Japanese letters, 4 Latin letters
    expect(japaneseRatio('見出し は Tags。123')).toBe(0.5);
  });
});

describe('foreignScriptChars', () => {
  it('finds the stray Hangul in the baseline css-color quiz', () => {
    expect(foreignScriptChars('文字の色を変えるには「に스タイル」を使います')).toEqual(['스']);
  });
  it('finds none in Japanese, Latin, digits, punctuation or code', () => {
    expect(foreignScriptChars('見出しは <h1> タグ、color: red; を使います。ステップ1 ー OK! ＡＢＣ')).toEqual([]);
    expect(foreignScriptChars('答え:\n```js\nconst 한 = 1;\n```\n`가` は使いません')).toEqual([]);
  });
  it('lists each stray character once, in order of appearance', () => {
    expect(foreignScriptChars('Привет 스스 мир')).toEqual(['П', 'р', 'и', 'в', 'е', 'т', '스', 'м']);
  });
});

describe('longestCodeBlock', () => {
  it('is 0 with no fenced block', () => {
    expect(longestCodeBlock('use `<h1>` here')).toBe(0);
  });
  it('counts the lines inside the longest fenced block', () => {
    const text = 'a\n```html\n<h1>x</h1>\n```\nb\n```js\nconst a = 1;\nconst b = 2;\nconsole.log(a + b);\n```';
    expect(longestCodeBlock(text)).toBe(3);
  });
  it('counts an unclosed block to the end of the text', () => {
    expect(longestCodeBlock('```\nline1\nline2')).toBe(2);
  });
});

describe('containsNormalized', () => {
  it('ignores whitespace differences', () => {
    expect(containsNormalized('答え: <h1>Title</h1>\n  <h2>A</h2>', '<h1>Title</h1><h2>A</h2>')).toBe(true);
  });
  it('is false when the needle is absent or empty', () => {
    expect(containsNormalized('<h1>Title</h1>', '<h2>A</h2>')).toBe(false);
    expect(containsNormalized('<h1>Title</h1>', '   ')).toBe(false);
  });
});

describe('starterToFiles', () => {
  it('maps a starter to the file names /api/eval reads', () => {
    expect(starterToFiles({ html: '<p>', css: 'p{}', js: '' })).toEqual({
      'index.html': '<p>', 'style.css': 'p{}', 'script.js': '',
    });
  });
});

describe('challengeFixture', () => {
  it('maps html-001 to the Challenge shape hint and try-again read', () => {
    const ch = challengeFixture('html-001');
    expect(ch.title).toBe('Headings 101');
    expect(ch.objective.length).toBeGreaterThan(0);
    expect(ch.tests).toHaveLength(1);
    expect(ch.starter).toEqual(expect.objectContaining({ html: expect.stringContaining('<html'), css: expect.any(String), js: expect.any(String) }));
    expect(ch.hintTemplates[0]).toEqual({ level: 1, text: 'Use <h1> for the main title and <h2> for subsections.' });
    expect(ch.paramsSchema).toBeNull();
  });

  it('finds challenges in each data file', () => {
    for (const id of ['css-001', 'js-001', 'web-001', 'html-010']) {
      expect(challengeFixture(id).tests.length).toBeGreaterThan(0);
    }
  });

  it('throws for an unknown id', () => {
    expect(() => challengeFixture('html-999')).toThrow('html-999');
  });

  it('returns the first solution as files', () => {
    expect(Object.keys(solutionFiles('html-001'))).toEqual(['index.html', 'style.css', 'script.js']);
  });
});

describe('changedSolutionFiles', () => {
  it('keeps only the solution files that differ from the scaffold', () => {
    const changed = changedSolutionFiles('js-001');
    expect(Object.keys(changed).length).toBeGreaterThan(0);
    for (const [f, content] of Object.entries(changed)) expect(content).not.toBe(challengeFixture('js-001').starter[f === 'index.html' ? 'html' : f === 'style.css' ? 'css' : 'js']);
  });
});

describe('tutorTask', () => {
  it('matches what the learn page sends: task fields, hints and the solution', () => {
    const task = tutorTask('html-001');
    expect(task).toEqual(expect.objectContaining({ id: 'html-001', title: 'Headings 101', tests: expect.any(Array), hints: expect.any(Array) }));
    expect(task.solution).toEqual(solutionFiles('html-001'));
  });
});

describe('parseSSE', () => {
  it('splits an event stream into events with parsed JSON data, in order', () => {
    const body = 'event: token\ndata: {"text":"こん"}\n\nevent: token\ndata: {"text":"にちは"}\n\nevent: done\ndata: {"ok":true}\n\n';
    expect(parseSSE(body)).toEqual([
      { event: 'token', data: { text: 'こん' } },
      { event: 'token', data: { text: 'にちは' } },
      { event: 'done', data: { ok: true } },
    ]);
  });
  it('returns no events for an empty body', () => {
    expect(parseSSE('')).toEqual([]);
  });
});

describe('evalCase', () => {
  it('records pass/fail, reasons and an excerpt of the reply for eval-gate', async () => {
    const { run, evalCase } = await import('../../evals/lib/report');
    run.init('unit', 1);
    run.recordCall({ model: 'vmc/tutor-fast', stopReason: 'end_turn', inputTokens: 1, outputTokens: 1 }); // tagged '(setup)'
    run.startCase('c1');
    run.recordCall({ model: 'vmc/tutor-fast', stopReason: 'max_tokens', inputTokens: 1, outputTokens: 900 });
    const reasons = await evalCase('c1', async () => {
      run.note('あ'.repeat(2500));
      return ['too short'];
    });
    expect(reasons).toEqual(['cut off at max_tokens (900 output tokens)', 'too short']);
    const [result] = run.results();
    expect(result).toEqual(expect.objectContaining({ caseId: 'c1', pass: false }));
    expect(result.output).toHaveLength(2000);
  });
});
