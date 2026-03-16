import type { VerifierResult } from "../types/index.js";

export interface NamedVerifierResult {
  verifier: string;
  result: VerifierResult;
}

export interface AggregatedResult {
  finalScore: number;
  breakdown: NamedVerifierResult[];
}

const HARD_FAIL_CAP = 30;

export function aggregateScores(
  results: NamedVerifierResult[],
): AggregatedResult {
  if (results.length === 0) {
    return { finalScore: 0, breakdown: results };
  }

  const hasSignatureFail = results.some((r) =>
    r.result.notes.some(
      (n) =>
        n.toLowerCase().includes("signature invalid") ||
        n.toLowerCase().includes("signature: skipped"),
    ),
  );

  const avg =
    results.reduce((sum, r) => sum + r.result.score, 0) / results.length;
  let finalScore = Math.round(avg);

  if (hasSignatureFail && finalScore > HARD_FAIL_CAP) {
    finalScore = HARD_FAIL_CAP;
  }

  return { finalScore, breakdown: results };
}
