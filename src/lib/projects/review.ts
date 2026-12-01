/**
 * Rubric scoring used by the review form to preview the result. The database recalculates
 * and enforces the same rules when the review is saved (submit_project_review), so this is
 * a preview only: score = awarded / available × 100, rounded to 2 decimals.
 */

export type Criterion = { id: string; title: string; maxPoints: number; minPoints: number | null };
export type ScoreInput = Record<string, number | null | undefined>;
export type ReviewOutcome = "passed" | "changes_requested" | "not_passed";

export type ScorePreview = {
  awarded: number;
  available: number;
  percent: number | null;
  complete: boolean;
  invalid: string[];
  belowMinimum: string[];
  meetsPassMark: boolean;
};

export function scorePreview(criteria: Criterion[], scores: ScoreInput, passMark: number): ScorePreview {
  const invalid: string[] = [];
  const belowMinimum: string[] = [];
  let awarded = 0;
  let complete = true;
  for (const c of criteria) {
    const v = scores[c.id];
    if (v === null || v === undefined || Number.isNaN(v)) {
      complete = false;
      continue;
    }
    if (!Number.isInteger(v) || v < 0 || v > c.maxPoints) {
      invalid.push(c.title);
      continue;
    }
    if (c.minPoints !== null && v < c.minPoints) belowMinimum.push(c.title);
    awarded += v;
  }
  const available = criteria.reduce((s, c) => s + c.maxPoints, 0);
  const percent = complete && !invalid.length && available > 0 ? Math.round((awarded * 10000) / available) / 100 : null;
  return { awarded, available, percent, complete, invalid, belowMinimum, meetsPassMark: percent !== null && percent >= passMark && !belowMinimum.length };
}

/** Why an outcome can't be chosen yet (null = it can). Mirrors the database rules. */
export function outcomeProblem(outcome: ReviewOutcome, preview: ScorePreview, passMark: number, feedback: string): string | null {
  if (!preview.complete) return "Score every criterion first.";
  if (preview.invalid.length) return `Check the score for: ${preview.invalid.join(", ")}.`;
  if (outcome === "passed" && !preview.meetsPassMark) {
    return preview.belowMinimum.length ? `A pass needs the minimum score for: ${preview.belowMinimum.join(", ")}.` : `A pass needs at least ${passMark}%.`;
  }
  if (outcome !== "passed" && !feedback.trim()) return "Explain what the learner should change.";
  return null;
}
