import assert from "node:assert/strict";
import test from "node:test";
import { recognitionContributions, recognitionScore, recognitionWeight, winsLabel } from "./recognition-score";

// Items from distinct prizes, for tests that are not about the once-per-prize rule.
const distinct = (weights: number[]) => weights.map((weight, index) => ({ prizeKey: `prize-${index}`, weight }));
const combineRecognitionWeights = (weights: number[]) => recognitionScore(distinct(weights));

test("recognitionWeight values major and other prize stages", () => {
  assert.equal(recognitionWeight("winner", true), 10);
  assert.equal(recognitionWeight("co_winner", false), 4);
  assert.equal(recognitionWeight("shortlist", true), 4);
  assert.equal(recognitionWeight("longlist", false), 1);
  assert.equal(recognitionWeight("notable", true), 0);
});

test("combineRecognitionWeights counts the best honour in full and discounts the rest", () => {
  assert.equal(combineRecognitionWeights([]), 0);
  assert.equal(combineRecognitionWeights([10]), 10);
  // Order of input does not matter: 10 + 4 * 0.6 = 12.4
  assert.equal(combineRecognitionWeights([4, 10]), 12);
  // 10 + 10 * 0.6 + 4 * 0.36 = 17.44
  assert.equal(combineRecognitionWeights([10, 4, 10]), 17);
  // Zero-point appearances do not take a place in the sequence.
  assert.equal(combineRecognitionWeights([0, 10, 0, 4]), 12);
});

test("a long run of minor listings cannot outscore two major wins", () => {
  const majorPair = combineRecognitionWeights([10, 10]);
  const manyLonglists = combineRecognitionWeights(Array(12).fill(2));
  assert.ok(majorPair > manyLonglists);
});

test("recognitionContributions discounts in weight order and keeps input positions", () => {
  assert.deepEqual(recognitionContributions(distinct([4, 10, 0])).map((value) => Math.round(value * 100) / 100), [2.4, 10, 0]);
  // Equal weights: the earlier one counts in full.
  assert.deepEqual(recognitionContributions(distinct([10, 10])), [10, 6]);
});

test("a prize counts once per book, using the book's best result from it", () => {
  const items = [
    { prizeKey: "national-book-awards", weight: 10 },
    { prizeKey: "national-book-awards", weight: 10 },
    { prizeKey: "pulitzer-prize", weight: 4 },
  ];
  assert.deepEqual(recognitionContributions(items).map((value) => Math.round(value * 100) / 100), [10, 0, 2.4]);
  assert.equal(recognitionScore(items), 12);
  // A finalist place does not add to a win from the same prize.
  assert.equal(recognitionScore([{ prizeKey: "a", weight: 4 }, { prizeKey: "a", weight: 10 }]), 10);
});

test("winsLabel names how many wins came from major prizes", () => {
  assert.equal(winsLabel(7, 3), "7 wins (3 major)");
  assert.equal(winsLabel(4, 4), "4 wins (all major)");
  assert.equal(winsLabel(1, 1), "1 win (major)");
  assert.equal(winsLabel(2, 0), "2 wins");
});
