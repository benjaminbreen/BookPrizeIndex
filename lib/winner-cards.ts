import type { RecentWinner } from "./browse-types";
import type { Award, AwardAppearance, Book } from "./types";

/**
 * Turns winning award appearances into the small records the winner cards show.
 * Used by the prize pages (winners by year) and the /winners/[year] pages.
 */

export function isWinningAppearance(appearance: Pick<AwardAppearance, "status">) {
  return appearance.status === "winner" || appearance.status === "co_winner";
}

type WinnerLookups = {
  booksById: Map<string, Book>;
  awardsById: Map<string, Award>;
  /** Used to rank prizes by size, so the best-known prizes come first within a year. */
  appearancesByAwardId?: Map<string, AwardAppearance[]>;
};

/**
 * One card per book. A book that won more than one prize in the list keeps the first
 * prize after sorting: newest year first, then major prizes, then larger prizes.
 */
export function winnerCards(appearances: AwardAppearance[], { booksById, awardsById, appearancesByAwardId }: WinnerLookups): RecentWinner[] {
  const prizeSize = (awardId: string) => appearancesByAwardId?.get(awardId)?.length ?? 0;
  const rows = appearances
    .filter(isWinningAppearance)
    .map((appearance) => ({ appearance, award: awardsById.get(appearance.awardId), book: booksById.get(appearance.bookId) }))
    .filter((row): row is { appearance: AwardAppearance; award: Award; book: Book } => Boolean(row.award && row.book))
    .sort((a, b) =>
      b.appearance.year - a.appearance.year
      || Number(b.award.awardType === "major_award") - Number(a.award.awardType === "major_award")
      || prizeSize(b.award.id) - prizeSize(a.award.id)
      || a.award.name.localeCompare(b.award.name)
      || a.book.title.localeCompare(b.book.title));

  const seen = new Set<string>();
  const cards: RecentWinner[] = [];
  for (const { appearance, award, book } of rows) {
    if (seen.has(book.id)) continue;
    seen.add(book.id);
    cards.push({
      bookId: book.id,
      slug: book.slug,
      title: book.title,
      author: book.authors.map((author) => author.name).join(", "),
      ...(book.thumbnailUrl ? { thumbnailUrl: book.thumbnailUrl } : {}),
      prize: award.name,
      year: appearance.year,
      major: award.awardType === "major_award",
    });
  }
  return cards;
}

/** Years with at least one winner, oldest first. */
export function winnerYears(appearances: AwardAppearance[]) {
  return [...new Set(appearances.filter(isWinningAppearance).map((appearance) => appearance.year))].sort((a, b) => a - b);
}
