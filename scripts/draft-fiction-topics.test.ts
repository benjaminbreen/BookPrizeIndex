import assert from "node:assert/strict";
import test from "node:test";
import type { Book } from "../lib/types";
import { normalizeTheme, sampleFictionForThemes } from "./draft-fiction-topics";

test("fiction theme sampling spreads across genres, with at least ten from each, deterministically", () => {
  const books = [
    ...Array.from({ length: 90 }, (_, i) => ({ id: `lit-${i}`, primarySubject: "Literary Fiction" })),
    ...Array.from({ length: 12 }, (_, i) => ({ id: `war-${i}`, primarySubject: "War Fiction" })),
  ] as Book[];
  const sample = sampleFictionForThemes(books, 20, "t");
  assert.equal(sample.filter((book) => book.primarySubject === "War Fiction").length, 10);
  assert.equal(sample.filter((book) => book.primarySubject === "Literary Fiction").length, 18);
  assert.deepEqual(sampleFictionForThemes(books, 20, "t"), sample);
});

test("themes are compared in lower case without stray punctuation", () => {
  assert.equal(normalizeTheme("  Grief, and Mourning! "), "grief and mourning");
  assert.equal(normalizeTheme("Mothers & Daughters"), "mothers & daughters");
});
