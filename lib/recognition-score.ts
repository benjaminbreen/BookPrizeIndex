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

/** One prize appearance for scoring: which prize it belongs to and its points before discounting. */
export type RecognitionItem = { prizeKey: string; weight: number };

/**
 * Each appearance's share of the score, in the order given.
 *
 * A prize counts once per book: only the book's best result from each prize scores,
 * so hardcover and paperback awards, or two categories of one prize, are not added
 * together. The counted results are then taken largest first, the first in full and
 * each further one discounted by FURTHER_HONOUR_FACTOR. Equal weights keep their
 * input order. Appearances that do not count get 0.
 */
export function recognitionContributions(items: RecognitionItem[]) {
  const bestIndexByPrize = new Map<string, number>();
  items.forEach((item, index) => {
    const current = bestIndexByPrize.get(item.prizeKey);
    if (current === undefined || item.weight > items[current].weight) bestIndexByPrize.set(item.prizeKey, index);
  });
  const counted = [...bestIndexByPrize.values()]
    .filter((index) => items[index].weight > 0)
    .sort((a, b) => items[b].weight - items[a].weight || a - b);
  const contributions = items.map(() => 0);
  let factor = 1;
  for (const index of counted) {
    contributions[index] = items[index].weight * factor;
    factor *= FURTHER_HONOUR_FACTOR;
  }
  return contributions;
}

/** A book's score from its prize appearances, rounded to a whole number. */
export function recognitionScore(items: RecognitionItem[]) {
  return Math.round(recognitionContributions(items).reduce((total, value) => total + value, 0));
}

/** "7 wins (3 major)", "4 wins (all major)", "1 win (major)" or "2 wins". */
export function winsLabel(wins: number, majorWins: number) {
  const noun = wins === 1 ? "win" : "wins";
  if (!majorWins) return `${wins} ${noun}`;
  if (majorWins >= wins) return `${wins} ${noun} (${wins === 1 ? "major" : "all major"})`;
  return `${wins} ${noun} (${majorWins} major)`;
}
