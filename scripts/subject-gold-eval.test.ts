import assert from "node:assert/strict";
import test from "node:test";
import { cleanFictionClassification } from "./fiction-subject-prompt";
import { isScorable, scoreRows, type ScoredRow } from "./subject-gold-eval";

const model = (primarySubject: string, secondarySubjects: string[] = []) => ({ primarySubject, secondarySubjects, tags: [], confidence: "high" as const, rationale: "" });

test("gold scoring counts exact primaries, swapped primary and secondary, and genre-set precision and recall", () => {
  const rows: ScoredRow[] = [
    { key: "a", title: "A", split: "tune", gold: { primary: "Literary Fiction", secondary: ["Historical Fiction"] }, model: model("Literary Fiction", ["Historical Fiction"]) },
    { key: "b", title: "B", split: "tune", gold: { primary: "Literary Fiction", secondary: ["Mystery, Crime & Thriller"] }, model: model("Mystery, Crime & Thriller", ["Literary Fiction"]) },
    { key: "c", title: "C", split: "tune", gold: { primary: "Family Saga" }, model: model("Historical Fiction", ["Family Saga"]) },
  ];
  const score = scoreRows(rows);
  assert.equal(score.strictPrimary, 0.333);
  assert.equal(score.primaryOrSwapped, 0.667);
  // Model genres: 2 + 2 + 2 = 6, of which 5 are in the gold sets; gold genres: 2 + 2 + 1 = 5, all found.
  assert.equal(score.genrePrecision, 0.833);
  assert.equal(score.genreRecall, 1);
  assert.deepEqual(score.perGenre["Historical Fiction"], { tp: 1, fp: 1, fn: 0, precision: 0.5, recall: 1 });
});

test("labels without a primary, marked can't tell, or moved to another book type are not scored", () => {
  assert.equal(isScorable({ primary: "Literary Fiction" }), true);
  assert.equal(isScorable({ primary: null, bookType: "poetry" }), false);
  assert.equal(isScorable({ primary: "Can't tell" }), false);
  assert.equal(isScorable({ primary: "Literary Fiction", bookType: "nonfiction" }), false);
  assert.equal(isScorable(undefined), false);
});

test("fiction answers drop the primary from secondaries, repeats, and names off the lists", () => {
  const subjects = [{ name: "Literary Fiction", description: "" }, { name: "Historical Fiction", description: "" }];
  const tags = [{ name: "Autofiction", description: "" }];
  const cleaned = cleanFictionClassification(
    { primarySubject: "Literary Fiction", secondarySubjects: ["Literary Fiction", "Historical Fiction", "Historical Fiction", "Noir"], tags: ["Autofiction", "Cozy"], confidence: "high", rationale: "x" },
    subjects,
    tags,
  );
  assert.deepEqual(cleaned.secondarySubjects, ["Historical Fiction"]);
  assert.deepEqual(cleaned.tags, ["Autofiction"]);
});
