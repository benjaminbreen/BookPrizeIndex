import assert from "node:assert/strict";
import test from "node:test";
import { selectGoldSample, type GoldCandidate, type Stratum } from "./subject-gold-sample";

function book(id: string, bookType: "fiction" | "nonfiction", primarySubject: string, confidence = "high", summary = "A plain story about people."): GoldCandidate {
  return { id, title: id, authors: ["A. Writer"], bookType, summary, awards: [], primarySubject, secondarySubjects: [], confidence };
}

const books: GoldCandidate[] = [
  ...Array.from({ length: 20 }, (_, i) => book(`lit-${i}`, "fiction", "Literary Fiction", i < 4 ? "medium" : "high")),
  ...Array.from({ length: 5 }, (_, i) => book(`ghost-${i}`, "fiction", "Literary Fiction", "high", "A house haunted by ghosts.")),
  ...Array.from({ length: 12 }, (_, i) => book(`bio-${i}`, "nonfiction", "Biography")),
  ...Array.from({ length: 6 }, (_, i) => book(`sci-${i}`, "nonfiction", "Science")),
];

const strata: Stratum[] = [
  { id: "fiction:hint-horror", bookType: "fiction", count: 3, summaryPattern: /haunt/i },
  { id: "fiction:literary", bookType: "fiction", count: 9, subjects: ["Literary Fiction"] },
  { id: "nonfiction:biography", bookType: "nonfiction", count: 6, subjects: ["Biography"] },
  { id: "nonfiction:other", bookType: "nonfiction", count: 3, otherSubjects: true },
];

test("the gold sample is deterministic, never repeats a book within the strata, and fills each stratum", () => {
  const first = selectGoldSample(books, { strata, repeats: { fiction: 2, nonfiction: 1 }, seed: "t" });
  const second = selectGoldSample(books, { strata, repeats: { fiction: 2, nonfiction: 1 }, seed: "t" });
  assert.deepEqual(first, second);

  const originals = first.filter((item) => item.split !== "repeat");
  assert.equal(new Set(originals.map((item) => item.bookId)).size, originals.length);
  const byStratum = (id: string) => originals.filter((item) => item.stratum === id);
  assert.equal(byStratum("fiction:hint-horror").length, 3);
  assert.ok(byStratum("fiction:hint-horror").every((item) => item.bookId.startsWith("ghost-")));
  assert.equal(byStratum("fiction:literary").length, 9);
  assert.ok(byStratum("nonfiction:other").every((item) => item.bookId.startsWith("sci-")));
});

test("the gold sample prefers books the classifier was unsure about and holds out a third", () => {
  const items = selectGoldSample(books, { strata, repeats: { fiction: 0, nonfiction: 0 }, seed: "t" });
  const literary = items.filter((item) => item.stratum === "fiction:literary");
  assert.equal(literary.filter((item) => item.current.confidence === "medium").length, 4);
  assert.equal(literary.filter((item) => item.split === "holdout").length, 3);
});

test("repeats come late in their block, point at the original key, and fiction precedes nonfiction", () => {
  const items = selectGoldSample(books, { strata, repeats: { fiction: 2, nonfiction: 1 }, seed: "t" });
  const lastFiction = items.map((item) => item.bookType).lastIndexOf("fiction");
  assert.ok(items.slice(lastFiction + 1).every((item) => item.bookType === "nonfiction"));
  const repeats = items.filter((item) => item.split === "repeat");
  assert.equal(repeats.length, 3);
  for (const repeat of repeats) {
    const original = items.find((item) => item.key === repeat.repeatOf);
    assert.ok(original && original.bookId === repeat.bookId && original.split !== "repeat");
    assert.ok(items.indexOf(repeat) > items.indexOf(original));
  }
  assert.deepEqual(items.map((item) => item.key).slice(0, 2), ["item-001", "item-002"]);
});
