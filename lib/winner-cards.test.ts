import assert from "node:assert/strict";
import test from "node:test";
import type { Award, AwardAppearance, Book } from "./types";
import { winnerCards, winnerYears } from "./winner-cards";

const book = (id: string, title: string) => ({ id, slug: id, title, authors: [{ name: `Author of ${title}` }] }) as unknown as Book;
const award = (id: string, name: string, awardType = "award") => ({ id, name, awardType }) as unknown as Award;
const appearance = (bookId: string, awardId: string, year: number, status = "winner") =>
  ({ id: `${bookId}-${awardId}-${year}`, bookId, awardId, year, status }) as unknown as AwardAppearance;

const booksById = new Map([book("a", "Alpha"), book("b", "Beta"), book("c", "Gamma")].map((item) => [item.id, item]));
const awardsById = new Map([award("small", "Small Prize"), award("big", "Big Prize", "major_award")].map((item) => [item.id, item]));

test("winner cards list newest years first, major prizes first, and skip non-winners", () => {
  const cards = winnerCards(
    [
      appearance("a", "small", 2025),
      appearance("b", "big", 2025),
      appearance("c", "small", 2026, "co_winner"),
      appearance("a", "big", 2024, "finalist"),
    ],
    { booksById, awardsById },
  );
  assert.deepEqual(cards.map((card) => [card.bookId, card.year, card.prize]), [
    ["c", 2026, "Small Prize"],
    ["b", 2025, "Big Prize"],
    ["a", 2025, "Small Prize"],
  ]);
});

test("a book that won twice gets one card, for its most notable win", () => {
  const cards = winnerCards([appearance("a", "small", 2025), appearance("a", "big", 2025)], { booksById, awardsById });
  assert.equal(cards.length, 1);
  assert.equal(cards[0].prize, "Big Prize");
});

test("winner years are distinct and sorted", () => {
  assert.deepEqual(winnerYears([appearance("a", "small", 2025), appearance("b", "big", 2019), appearance("c", "small", 2025), appearance("c", "big", 2010, "finalist")]), [2019, 2025]);
});
