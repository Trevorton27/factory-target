import { describe, it, expect } from 'vitest';
import type { TestResult } from '@aict/services/types';
import {
  validateCode,
  formatTestResults,
  getTestStatusEmoji,
  analyzeTestFailures,
} from './test-runner';

const result = (passedIds: string[], failedIds: string[]) =>
  ({ passed: failedIds.length === 0, passedIds, failedIds, messages: {} }) as TestResult;

const HTML = '<!DOCTYPE html><html><body></body></html>';

describe('validateCode', () => {
  it('accepts a file set with a well-formed HTML file', () => {
    expect(validateCode({ 'index.html': HTML })).toEqual({ valid: true, errors: [] });
  });

  it('rejects a file set with no HTML file', () => {
    const r = validateCode({ 'script.js': 'console.log(1)' });
    expect(r.valid).toBe(false);
    expect(r.errors).toContain('No HTML file found');
  });

  it('flags an HTML file missing <html> and <!DOCTYPE>', () => {
    const r = validateCode({ 'index.html': '<div>hi</div>' });
    expect(r.valid).toBe(false);
    expect(r.errors).toContain('index.html: Missing HTML structure');
  });
});

describe('formatTestResults', () => {
  it('reports passed over total', () => {
    expect(formatTestResults(result(['a', 'b', 'c'], ['d']))).toBe('3/4 tests passed');
  });
});

describe('getTestStatusEmoji', () => {
  it.each([
    [['a', 'b', 'c', 'd'], [], '✅'],
    [['a', 'b', 'c'], ['d'], '🟡'],
    [['a', 'b'], ['c', 'd'], '🟠'],
    [['a'], ['b', 'c', 'd'], '❌'],
  ])('passed=%j failed=%j -> %s', (p, f, emoji) => {
    expect(getTestStatusEmoji(result(p as string[], f as string[]))).toBe(emoji);
  });
});

describe('analyzeTestFailures', () => {
  it('returns unique concept tags for failed tests only', () => {
    const task = {
      tests: [
        { id: 't1', conceptTag: 'selectors' },
        { id: 't2', conceptTag: 'selectors' },
        { id: 't3', conceptTag: 'events' },
        { id: 't4' },
      ],
    };
    expect(analyzeTestFailures(result(['t3'], ['t1', 't2', 't4']), task)).toEqual(['selectors']);
  });
});
