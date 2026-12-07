// Clears old per-route results before a run, and afterwards merges them into
// evals/results/latest.json and prints the summary table.
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { resultsDir, type RouteReport } from './report';

let started = 0;

export function setup() {
  started = Date.now();
  rmSync(resultsDir, { recursive: true, force: true });
  mkdirSync(resultsDir, { recursive: true });
}

export function teardown() {
  if (!existsSync(resultsDir)) return;
  const reports = readdirSync(resultsDir)
    .filter((f) => f.endsWith('.json') && f !== 'latest.json')
    .map((f) => JSON.parse(readFileSync(path.join(resultsDir, f), 'utf8')) as RouteReport);

  const calls = reports.flatMap((r) => r.calls);
  const summary = {
    finishedAt: new Date().toISOString(),
    wallSeconds: Math.round((Date.now() - started) / 1000),
    routes: reports.map((r) => ({
      route: r.route,
      passed: r.cases.filter((c) => c.pass).length,
      total: r.cases.length,
      floor: r.floor,
      failures: r.cases.filter((c) => !c.pass).map((c) => ({ caseId: c.caseId, reasons: c.reasons })),
    })),
    calls: calls.length,
    inputTokens: calls.reduce((n, c) => n + c.inputTokens, 0),
    outputTokens: calls.reduce((n, c) => n + c.outputTokens, 0),
    truncated: calls.filter((c) => c.stopReason === 'max_tokens').length,
    byModel: Object.fromEntries(
      [...new Set(calls.map((c) => c.model))].map((m) => {
        const mc = calls.filter((c) => c.model === m);
        return [m, { calls: mc.length, inputTokens: mc.reduce((n, c) => n + c.inputTokens, 0), outputTokens: mc.reduce((n, c) => n + c.outputTokens, 0) }];
      }),
    ),
  };
  writeFileSync(path.join(resultsDir, 'latest.json'), JSON.stringify(summary, null, 2));

  console.log('\nEval summary');
  for (const r of summary.routes) {
    console.log(`  ${r.route.padEnd(18)} ${r.passed}/${r.total}  (floor ${r.floor})${r.passed < r.floor ? '  BELOW FLOOR' : ''}`);
  }
  console.log(`  calls ${summary.calls}, input tokens ${summary.inputTokens}, output tokens ${summary.outputTokens}, truncated ${summary.truncated}, ${summary.wallSeconds}s`);
  for (const [m, s] of Object.entries(summary.byModel)) console.log(`  ${m}: ${s.calls} calls, in ${s.inputTokens}, out ${s.outputTokens}`);
}
