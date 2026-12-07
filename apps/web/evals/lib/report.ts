// Collects eval results for one eval file and writes them to evals/results/<route>.json.
// global-setup.ts merges those files into the run summary. Each eval file gets its own
// module instance, so `run` is per file.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export type CallRecord = { caseId: string; model: string; stopReason: string | null; inputTokens: number; outputTokens: number };
export type CaseResult = { caseId: string; pass: boolean; reasons: string[]; ms: number; output?: string };

/** How much of each reply is kept in the results, for eval-gate to show actual outputs. */
const OUTPUT_EXCERPT = 2000;
export type RouteReport = { route: string; floor: number; cases: CaseResult[]; calls: CallRecord[] };

export const resultsDir = path.resolve(__dirname, '..', 'results');

const report: RouteReport = { route: '(unnamed)', floor: 0, cases: [], calls: [] };
let currentCase = '(setup)';
let currentOutput: string | undefined;

export const run = {
  init(route: string, floor: number) {
    report.route = route;
    report.floor = floor;
  },
  /** Tag model calls made from now on with this case id. */
  startCase(caseId: string) {
    currentCase = caseId;
    currentOutput = undefined;
  },
  /** Keep (an excerpt of) the reply the current case is judged on. */
  note(output: string) {
    currentOutput = output.slice(0, OUTPUT_EXCERPT);
  },
  results(): readonly CaseResult[] {
    return report.cases;
  },
  recordCall(call: Omit<CallRecord, 'caseId'>) {
    report.calls.push({ caseId: currentCase, ...call });
  },
  callsFor(caseId: string) {
    return report.calls.filter((c) => c.caseId === caseId);
  },
  recordCase(result: CaseResult) {
    report.cases.push(result);
  },
  passed() {
    return report.cases.filter((c) => c.pass).length;
  },
  /** One line per failed case, for the floor assertion's message. */
  failureSummary() {
    const failed = report.cases.filter((c) => !c.pass);
    return failed.length ? failed.map((c) => `${c.caseId}: ${c.reasons.join('; ')}`).join('\n') : 'no failed cases';
  },
  write() {
    mkdirSync(resultsDir, { recursive: true });
    writeFileSync(path.join(resultsDir, `${report.route}.json`), JSON.stringify(report, null, 2));
  },
};

/** Common checks on a case's model calls: at least one call, none cut off or failed. */
export function callReasons(caseId: string): string[] {
  const calls = run.callsFor(caseId);
  if (calls.length === 0) return ['no model call was recorded'];
  return calls.flatMap((c) =>
    c.stopReason === 'max_tokens' ? [`cut off at max_tokens (${c.outputTokens} output tokens)`]
      : c.stopReason === 'error' ? ['model call failed'] : [],
  );
}

/** Runs one case: tags its model calls, collects failure reasons, records the result. */
export async function evalCase(caseId: string, body: () => Promise<string[]>): Promise<string[]> {
  run.startCase(caseId);
  const t = Date.now();
  let reasons: string[];
  try {
    reasons = await body();
  } catch (err) {
    reasons = [`threw: ${err instanceof Error ? err.message : String(err)}`];
  }
  reasons = [...callReasons(caseId), ...reasons];
  run.recordCase({ caseId, pass: reasons.length === 0, reasons, ms: Date.now() - t, output: currentOutput });
  // A single case doesn't fail the run (small samples are noisy); the floor test does.
  if (reasons.length) console.warn(`[eval ${report.route}] ${caseId} failed: ${reasons.join('; ')}`);
  return reasons;
}
