import type { AwardStatus } from "./types";

/**
 * How much each further honour counts, relative to the one before it. A book's
 * best honour counts in full, the next 0.6 of its points, the next 0.36, and so on.
 *
 * Far more prizes run each year now than in the 1970s, and longlists were rare
 * before 2000, so a plain sum lets recent books stack points that older books had
 * no chance to earn. Discounting further honours keeps a major win decisive while
 * stopping a long awards season from dominating the rankings.
 */
export const FURTHER_HONOUR_FACTOR = 0.6;

/** Points for one prize appearance, before the further-honour discount. */
export function recognitionWeight(status: AwardStatus, isMajorAward: boolean) {
  if (status === "winner" || status === "co_winner") return isMajorAward ? 10 : 4;
  if (status === "finalist" || status === "shortlist") return isMajorAward ? 4 : 2;
  if (status === "longlist") return isMajorAward ? 2 : 1;
  return 0;
}

/** Combines a book's appearance points into its score, rounded to a whole number. */
export function combineRecognitionWeights(weights: number[]) {
  const sorted = weights.filter((weight) => weight > 0).sort((a, b) => b - a);
  let total = 0;
  let factor = 1;
  for (const weight of sorted) {
    total += weight * factor;
    factor *= FURTHER_HONOUR_FACTOR;
  }
  return Math.round(total);
}
