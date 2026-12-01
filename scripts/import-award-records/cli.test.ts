import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import {
  buildPrizeRegistryEntry,
  listImporters,
  renderImporterTemplate,
  renderImporterTestTemplate,
  resolveImporterScript,
} from "./cli";

test("listImporters excludes shared helpers and test files", async () => {
  const importers = await listImporters();
  assert.ok(importers.length >= 60);
  assert.ok(importers.includes("pulitzer"));
  assert.ok(importers.includes("womens-prize-nonfiction"));
  assert.ok(!importers.includes("cli"));
  assert.ok(!importers.includes("helpers"));
  assert.ok(!importers.includes("validate"));
  assert.ok(!importers.some((name) => name.endsWith(".test")));
});

test("resolveImporterScript resolves direct names and common registry aliases", async () => {
  const pulitzer = await resolveImporterScript("pulitzer-prize");
  assert.equal(pulitzer && path.basename(pulitzer), "pulitzer.ts");

  const nba = await resolveImporterScript("nba");
  assert.equal(nba && path.basename(nba), "national-book-awards.ts");

  const womens = await resolveImporterScript("womens-prize-nonfiction");
  assert.equal(womens && path.basename(womens), "womens-prize-nonfiction.ts");

  const missing = await resolveImporterScript("nonexistent-prize-xyz");
  assert.equal(missing, null);
});

test("scaffold templates include bookType and guarded entrypoint", () => {
  const options = {
    id: "booker-prize",
    name: "Booker Prize",
    organization: "Booker Prize Foundation",
    geography: "United Kingdom / International",
    bookType: "fiction" as const,
    awardType: "major_award" as const,
    scope: "general" as const,
    categoryId: "booker-prize-fiction",
    categoryName: "Fiction",
    sourceUrl: "https://en.wikipedia.org/wiki/Booker_Prize",
    sourceLabel: "Wikipedia: Booker Prize",
    officialUrl: "https://thebookerprizes.com/",
    importStrategy: "mediawiki-wikitable",
  };

  const entry = buildPrizeRegistryEntry(options);
  assert.equal(entry.bookType, "fiction");
  assert.equal(entry.categories[0]?.bookType, "fiction");
  assert.equal(entry.categories[0]?.sourceConfidence, "secondary");

  const importer = renderImporterTemplate(options);
  assert.ok(importer.includes("export function parseBookerPrizeRecords("));
  assert.ok(importer.includes("pathToFileURL(process.argv[1]).href === import.meta.url"));
  assert.ok(importer.includes("fetchMediaWikiWikitext"));

  const unitTest = renderImporterTestTemplate(options);
  assert.ok(unitTest.includes('import { parseBookerPrizeRecords } from "./booker-prize"'));
  assert.ok(unitTest.includes('bookType: "fiction"'));
});
