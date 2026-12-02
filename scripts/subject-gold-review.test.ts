import assert from "node:assert/strict";
import test from "node:test";
import { pickReviewChanges, type Change } from "./subject-gold-review";
import type { GoldCandidate } from "./subject-gold-sample";

const candidate = (id: string, primarySubject: string): GoldCandidate => ({ id, title: id, authors: [], bookType: "nonfiction", summary: "", awards: [], primarySubject, secondarySubjects: [] });
const change = (id: string, from: string, to: string): Change => ({ before: candidate(id, from), after: candidate(id, to) });

test("review picks cover the most common kinds of change first, then go round again", () => {
  const changes = [
    ...Array.from({ length: 6 }, (_, i) => change(`memoir-${i}`, "Memoir & Autobiography", "American History")),
    ...Array.from({ length: 3 }, (_, i) => change(`med-${i}`, "Medicine & Public Health", "Psychology & Mind")),
    change("phil-0", "Politics & Government", "Philosophy & Ideas"),
  ];
  const picked = pickReviewChanges(changes, 5);
  assert.deepEqual(picked.map((item) => item.kind), [
    "Memoir & Autobiography -> American History",
    "Medicine & Public Health -> Psychology & Mind",
    "Politics & Government -> Philosophy & Ideas",
    "Memoir & Autobiography -> American History",
    "Medicine & Public Health -> Psychology & Mind",
  ]);
  assert.equal(new Set(picked.map((item) => item.change.after.id)).size, 5);
  assert.deepEqual(pickReviewChanges(changes, 5), picked);
});
