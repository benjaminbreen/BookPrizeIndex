import assert from "node:assert/strict";
import test from "node:test";
import { largestDifferences } from "./compare-query-models";

const report = (model: string, scores: Record<string, number>) => ({
  queryExpansionModel: model,
  queryCount: Object.keys(scores).length,
  averageNdcgAt10: 0,
  averagePrecisionAt10: 0,
  averageExcellentAt10: 0,
  averageAnchorRecallAt25: 0,
  expectedInTop10: 0,
  expectedCount: 0,
  rows: Object.entries(scores).map(([query, ndcgAt10]) => ({ query, metrics: { ndcgAt10 } })),
});

test("largestDifferences orders shared queries by the size of the change in either direction", () => {
  const rows = largestDifferences(
    report("gpt-5.4-nano", { war: 0.5, cities: 0.4, birds: 0.3, "only baseline": 0.9 }),
    report("gpt-6-luna", { war: 0.45, cities: 0.1, birds: 0.6 }),
  );
  assert.deepEqual(rows.map((row) => row.query), ["cities", "birds", "war"]);
  assert.equal(rows[0].candidate, 0.1);
});
