import assert from "node:assert/strict";
import test from "node:test";
import { combineRecognitionWeights, recognitionWeight } from "./recognition-score";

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
