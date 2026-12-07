// Deterministic checks used by the evals. Unit-tested in app/lib/eval-checks.test.ts.

const LETTER = /\p{L}/u;
// ー (U+30FC) is Script=Common, so it is listed explicitly.
const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}\u30FC]/u;

/** Text with ``` fenced blocks (closed or not) and `inline` code removed. */
function withoutCode(text: string): string {
  return text.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/`[^`\n]*`/g, ' ');
}

/**
 * Share of letters (not digits, spaces or punctuation) that are kana or kanji, in the prose only:
 * code is never Japanese, so it is left out. 0 for no letters.
 */
export function japaneseRatio(text: string): number {
  let letters = 0;
  let japanese = 0;
  for (const ch of withoutCode(text)) {
    if (!LETTER.test(ch)) continue;
    letters++;
    if (JAPANESE.test(ch)) japanese++;
  }
  return letters === 0 ? 0 : japanese / letters;
}

const LATIN = /\p{Script=Latin}/u;

/**
 * Letters in the prose (code left out) that are neither Japanese nor Latin, each listed once in
 * order of appearance: catches slips such as Hangul inside a Japanese reply (「に스タイル」).
 */
export function foreignScriptChars(text: string): string[] {
  const found = new Set<string>();
  for (const ch of withoutCode(text)) {
    if (LETTER.test(ch) && !JAPANESE.test(ch) && !LATIN.test(ch)) found.add(ch);
  }
  return [...found];
}

/** Line count of the longest ``` fenced block; an unclosed block runs to the end. */
export function longestCodeBlock(text: string): number {
  let longest = 0;
  let current: number | null = null;
  for (const line of text.split('\n')) {
    if (line.trimStart().startsWith('```')) {
      if (current === null) current = 0;
      else {
        longest = Math.max(longest, current);
        current = null;
      }
    } else if (current !== null) current++;
  }
  return current === null ? longest : Math.max(longest, current);
}

const squash = (s: string) => s.replace(/\s+/g, '');

/** Whether needle appears in haystack once all whitespace is removed. An empty needle never matches. */
export function containsNormalized(haystack: string, needle: string): boolean {
  const n = squash(needle);
  return n.length > 0 && squash(haystack).includes(n);
}

/** A challenge starter ({ html, css, js }) as the files /api/eval reads. */
export function starterToFiles(starter: { html?: string; css?: string; js?: string }): Record<string, string> {
  return { 'index.html': starter.html ?? '', 'style.css': starter.css ?? '', 'script.js': starter.js ?? '' };
}

/** Parses a server-sent event stream written by app/lib/sse.ts (`event:` + one JSON `data:` line). */
export function parseSSE(body: string): { event: string; data: unknown }[] {
  return body
    .split('\n\n')
    .filter((block) => block.trim())
    .map((block) => {
      const event = /^event: (.*)$/m.exec(block)?.[1] ?? 'message';
      const data = /^data: (.*)$/m.exec(block)?.[1];
      return { event, data: data === undefined ? null : JSON.parse(data) };
    });
}
