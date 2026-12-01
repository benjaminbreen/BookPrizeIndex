import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import { validatePrizeRegistry, validateRawCorpus } from "./validate";

function samplePrize(overrides: Partial<PrizeRegistryEntry> = {}): PrizeRegistryEntry {
  return {
    id: "sample-prize",
    name: "Sample Prize",
    organization: "Sample Foundation",
    geography: "United States",
    categories: [
      {
        id: "sample-prize-nonfiction",
        name: "Nonfiction",
        sourceUrl: "https://example.org/sample",
        sourceLabel: "Sample archive",
        sourceConfidence: "official",
        importStrategy: "html-archive",
      },
    ],
    ...overrides,
  };
}

function sampleRecord(overrides: Partial<RawAwardRecord> = {}): RawAwardRecord {
  return {
    awardId: "sample-prize",
    awardName: "Sample Prize",
    categoryId: "sample-prize-nonfiction",
    categoryName: "Nonfiction",
    year: 2024,
    status: "winner",
    title: "The Sample History",
    authors: ["Jane Doe"],
    sourceUrl: "https://example.org/sample/2024",
    sourceLabel: "Sample archive",
    sourceConfidence: "official",
    ...overrides,
  };
}

test("validatePrizeRegistry accepts valid entries and flags duplicates or missing fields", () => {
  assert.deepEqual(validatePrizeRegistry([samplePrize()]), []);

  const issues = validatePrizeRegistry([
    samplePrize(),
    samplePrize({ organization: "" }),
    samplePrize({ id: "empty-prize", categories: [] }),
    samplePrize({ id: "dynamic-prize", allowDynamicCategories: true, categories: [] }),
  ]);

  assert.ok(issues.some((issue) => issue.code === "duplicate_prize_id" && issue.prizeId === "sample-prize"));
  assert.ok(issues.some((issue) => issue.code === "duplicate_category_id" && issue.categoryId === "sample-prize-nonfiction"));
  assert.ok(issues.some((issue) => issue.code === "missing_prize_field" && issue.prizeId === "sample-prize"));
  assert.ok(issues.some((issue) => issue.code === "empty_prize_categories" && issue.prizeId === "empty-prize"));
  assert.ok(!issues.some((issue) => issue.prizeId === "dynamic-prize"));
});

test("validateRawCorpus passes for valid records matching the prize registry", () => {
  const result = validateRawCorpus([sampleRecord()], [samplePrize()]);
  assert.equal(result.ok, true);
  assert.equal(result.totals.unknownAwardIds, 0);
  assert.equal(result.totals.unregisteredCategories, 0);
  assert.equal(result.totals.unusedRegisteredPrizes, 0);
});

test("validateRawCorpus fails on unknown awardId and unregistered categoryId unless allowDynamicCategories is set", () => {
  const strictResult = validateRawCorpus(
    [
      sampleRecord({ awardId: "unregistered-prize" }),
      sampleRecord({ categoryId: "sample-prize-fiction", categoryName: "Fiction" }),
    ],
    [samplePrize()],
  );
  assert.equal(strictResult.ok, false);
  assert.equal(strictResult.totals.unknownAwardIds, 1);
  assert.equal(strictResult.totals.unregisteredCategories, 1);
  assert.equal(strictResult.unknownAwardIds[0]?.awardId, "unregistered-prize");
  assert.equal(strictResult.unregisteredCategories[0]?.categoryId, "sample-prize-fiction");

  const dynamicResult = validateRawCorpus(
    [sampleRecord({ categoryId: "sample-prize-historical-subcat", categoryName: "Historical Subcat" })],
    [samplePrize({ allowDynamicCategories: true })],
  );
  assert.equal(dynamicResult.ok, true);
  assert.equal(dynamicResult.totals.unregisteredCategories, 0);
});

test("validateRawCorpus reports unused registered prizes without failing validation", () => {
  const result = validateRawCorpus(
    [sampleRecord()],
    [samplePrize(), samplePrize({ id: "upcoming-prize", categories: [{ id: "upcoming-cat", name: "Fiction", sourceUrl: "https://example.org", sourceLabel: "Archive", sourceConfidence: "official", importStrategy: "html" }] })],
  );
  assert.equal(result.ok, true);
  assert.deepEqual(result.unusedRegisteredPrizes, ["upcoming-prize"]);
});

test("validatePrizeRegistry and validateRawCorpus reject invalid bookType values", () => {
  const badPrize = samplePrize({ bookType: "cookbook" as never });
  const registryIssues = validatePrizeRegistry([badPrize]);
  assert.ok(registryIssues.some((issue) => issue.code === "invalid_book_type"));

  const badRecordResult = validateRawCorpus(
    [sampleRecord({ bookType: "cookbook" as never })],
    [samplePrize({ bookType: "fiction" })],
  );
  assert.equal(badRecordResult.ok, false);
  assert.ok(badRecordResult.qualityIssues.some((issue) => issue.code === "invalid_book_type"));
});
