import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';

// AC 9: model ids and credentials come only from app/lib/ai.ts (AI Gateway virtual models + OIDC).
const webRoot = path.resolve(__dirname, '..', '..');
const repoRoot = path.resolve(webRoot, '..', '..');
const AI_MODULE = path.join(webRoot, 'app', 'lib', 'ai.ts');

const LEGACY_ENV = ['ANTHROPIC_API_KEY', 'MODEL_FAST', 'MODEL_SMART', 'CLAUDE_MODEL'];
const ENV_READ = new RegExp(`process\\.env(?:\\.|\\[\\s*['"\`])(${LEGACY_ENV.join('|')})\\b`);
const NEW_CLIENT = /new\s+Anthropic\s*\(/;

function sourceFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules' || name === '.next') return [];
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx|js)$/.test(name) && !/\.test\.(ts|tsx|js)$/.test(name) ? [full] : [];
  });
}

const packagesDir = path.join(repoRoot, 'packages');
const files = [
  ...sourceFiles(path.join(webRoot, 'app')),
  path.join(webRoot, 'middleware.ts'),
  ...sourceFiles(path.join(webRoot, 'evals')),
  ...sourceFiles(path.join(repoRoot, 'scripts')),
  ...readdirSync(packagesDir).flatMap((pkg) => sourceFiles(path.join(packagesDir, pkg, 'src'))),
].filter((f) => existsSync(f));

const rel = (f: string) => path.relative(repoRoot, f);

describe('no legacy model config', () => {
  it('scans the app, middleware, evals, repo scripts and package sources', () => {
    expect(files).toContain(AI_MODULE);
    expect(files.some((f) => f.includes(`${path.sep}packages${path.sep}services${path.sep}src${path.sep}`))).toBe(true);
    expect(files.some((f) => f.includes(`${path.sep}evals${path.sep}`) && f.endsWith('.eval.ts'))).toBe(true);
    expect(files).toContain(path.join(repoRoot, 'scripts', 'enhance-tasks-with-ai.ts'));
  });

  it('no source file reads ANTHROPIC_API_KEY, MODEL_FAST, MODEL_SMART or CLAUDE_MODEL', () => {
    const offenders = files.filter((f) => ENV_READ.test(readFileSync(f, 'utf8'))).map(rel);
    expect(offenders).toEqual([]);
  });

  it('only app/lib/ai.ts constructs an Anthropic client', () => {
    const offenders = files.filter((f) => f !== AI_MODULE && NEW_CLIENT.test(readFileSync(f, 'utf8'))).map(rel);
    expect(offenders).toEqual([]);
  });
});
