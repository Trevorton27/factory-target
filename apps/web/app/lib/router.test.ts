import { describe, it, expect } from 'vitest';
import { chooseModel } from './router';

describe('chooseModel', () => {
  it('sends small tasks to the fast alias', () => {
    expect(chooseModel('small')).toBe('vmc/tutor-fast');
  });

  it.each(['code', 'grading', 'quiz'] as const)('sends %s to the smart alias', (task) => {
    expect(chooseModel(task)).toBe('vmc/tutor-smart');
  });
});
