import type { Verdict } from '../data/types';
import type { WorkspaceCaseOutcome } from '../store/useAppStore';
import type { ExecuteBatchResult, ExecuteResult } from './api';

export interface SampleCase {
  input: string;
  output: string;
}

export interface EvaluatedRunResult {
  verdict: Verdict | 'Ran';
  reason?: string;
  timeMs: number;
  cpuMs?: number;
  input: string;
  expected: string | null;
  actual: string;
  stderr?: string;
  exitCode?: number;
  caseLabel?: string;
  passedCount?: number;
  totalCases?: number;
  outcomes?: WorkspaceCaseOutcome[];
}

export interface BatchSubmissionSummary {
  finalVerdict: Verdict;
  failedTest?: number;
  maxWallMs: number;
  passedCount: number;
  caseOutcomes: WorkspaceCaseOutcome[];
  lastResult: EvaluatedRunResult | null;
}

export function evaluateBatchSubmission(
  validSamples: SampleCase[],
  batch: ExecuteBatchResult,
): BatchSubmissionSummary {
  let finalVerdict: Verdict = 'Accepted';
  let failedTest: number | undefined;
  let maxWallMs = 0;
  let lastResult: EvaluatedRunResult | null = null;
  let passedCount = 0;
  const caseOutcomes: WorkspaceCaseOutcome[] = validSamples.map((_, idx) => ({
    index: idx + 1,
    status: 'pending',
  }));

  if (validSamples.length === 0) {
    return { finalVerdict, failedTest, maxWallMs, passedCount, caseOutcomes, lastResult };
  }

  const fallbackError = batch.error || 'Execution error';

  for (let i = 0; i < validSamples.length; i++) {
    const sample = validSamples[i];
    const res: ExecuteResult =
      batch.ok && batch.results[i]
        ? batch.results[i]
        : {
            ok: false,
            verdict: 'Runtime Error',
            reason: fallbackError,
            stdout: '',
            stderr: fallbackError,
            exitCode: 1,
            wallMs: 0,
            cpuMs: 0,
            error: fallbackError,
          };

    maxWallMs = Math.max(maxWallMs, res.wallMs);
    const passed = res.verdict === 'Accepted';
    caseOutcomes[i] = {
      index: i + 1,
      status: passed ? 'passed' : 'failed',
      verdict: res.verdict,
      timeMs: res.wallMs,
    };

    lastResult = {
      verdict: res.verdict,
      reason: res.reason,
      timeMs: res.wallMs,
      cpuMs: res.cpuMs,
      input: sample.input,
      expected: sample.output,
      actual: res.stdout,
      stderr: res.stderr,
      exitCode: res.exitCode,
      caseLabel: `Sample ${i + 1} / ${validSamples.length}`,
    };

    if (passed) {
      passedCount += 1;
    } else {
      finalVerdict = res.verdict === 'Ran' ? 'Wrong Answer' : res.verdict;
      failedTest = i + 1;
      break;
    }
  }

  return {
    finalVerdict,
    failedTest,
    maxWallMs,
    passedCount,
    caseOutcomes,
    lastResult,
  };
}
