import assert from "node:assert/strict";
import test from "node:test";
import type { WikipediaBookEvidence } from "../../lib/types";
import { applyCuration, isTrustedWikipediaBookEvidence } from "./curation";

function makeEvidence(extract: string, overrides: Partial<WikipediaBookEvidence> = {}): WikipediaBookEvidence {
  return {
    bookId: "book-test",
    pageTitle: "Test",
    url: "https://en.wikipedia.org/wiki/Test",
    extract,
    matchedBy: "title",
    confidence: "high",
    attribution: {
      label: "Wikipedia",
      url: "https://en.wikipedia.org/wiki/Test",
      license: "CC BY-SA 4.0",
      licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    },
    ...overrides,
  };
}

test("isTrustedWikipediaBookEvidence accepts nonfiction and fiction book leads", () => {
  assert.equal(isTrustedWikipediaBookEvidence(makeEvidence("Evicted is a 2016 non-fiction book by Matthew Desmond.")), true);
  assert.equal(isTrustedWikipediaBookEvidence(makeEvidence("Beloved is a 1987 novel by American novelist Toni Morrison.")), true);
  assert.equal(isTrustedWikipediaBookEvidence(makeEvidence("Wolf Hall is a 2009 historical novel by English author Hilary Mantel.")), true);
  assert.equal(isTrustedWikipediaBookEvidence(makeEvidence("Tenth of December is a 2013 short story collection by George Saunders.")), true);
  assert.equal(isTrustedWikipediaBookEvidence(makeEvidence("The Left Hand of Darkness is a 1969 science fiction novel by Ursula K. Le Guin.")), true);
  assert.equal(isTrustedWikipediaBookEvidence(makeEvidence("Citizen is a 2014 poetry collection by Claudia Rankine.")), true);
});

test("isTrustedWikipediaBookEvidence rejects non-book entities and low-confidence leads without an infobox", () => {
  assert.equal(isTrustedWikipediaBookEvidence(makeEvidence("Toni Morrison was an American novelist and professor.")), false);
  assert.equal(isTrustedWikipediaBookEvidence(makeEvidence("Beloved is a 1987 novel.", { confidence: "medium" })), false);
  assert.equal(
    isTrustedWikipediaBookEvidence(makeEvidence("Beloved is a 1987 novel.", { confidence: "medium", infobox: { author: "Toni Morrison" } })),
    true,
  );
});

test("applyCuration removes fields curated as null and overrides the rest", () => {
  const items = new Map<string, { id: string; title: string; publicationYear?: number; summary?: string; sourceIds: string[] }>([
    ["book-a", { id: "book-a", title: "A", publicationYear: 1983, summary: "Describes another volume.", sourceIds: ["source-1"] }],
  ]);
  applyCuration(items, { "book-a": { publicationYear: 2002, summary: null as unknown as string, sourceIds: ["source-2"] } });
  const book = items.get("book-a")!;
  assert.equal(book.publicationYear, 2002);
  assert.equal("summary" in book, false);
  assert.deepEqual(book.sourceIds, ["source-1", "source-2"]);
});
