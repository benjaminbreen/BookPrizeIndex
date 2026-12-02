import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import { fetchMediaWikiWikitext, readPrizeRegistry, writeRawAwardRecords } from "./helpers";
import {
  extractWikitableSources,
  findColumn,
  finalizeAwardRecords,
  parseStarredNovelTable,
  parseWikitableGrid,
  summarizeRecords,
} from "./wikitable-grid";

const PRIZE_ID = "nebula-award";
const CATEGORY_ID = "nebula-best-novel";
const OUTPUT_FILE = "nebula-award.json";
const SOURCE_PAGE = "Nebula Award for Best Novel";

/**
 * One table, Year | Author | Novel | Publisher or publication | Ref. Winners have
 * an asterisk after the author and a yellow row. Years are SFWA's own labels,
 * which name the publication year (the ceremony is the following spring).
 */
export function parseNebulaAwardRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const tables = extractWikitableSources(wikitext)
    .map(parseWikitableGrid)
    .filter((table) => findColumn(table.headers, /^author/) >= 0 && findColumn(table.headers, /^novel/) >= 0);
  if (!tables.length) throw new Error("Could not find the Nebula Award for Best Novel table.");

  const entries = tables.flatMap((table) => parseStarredNovelTable(table, { titleHeader: /^novel/, nomineeStatus: "finalist" }));
  return finalizeAwardRecords(prize, category, entries);
}

async function main() {
  const registry = await readPrizeRegistry();
  const prize = registry.find((entry) => entry.id === PRIZE_ID);
  const category = prize?.categories.find((entry) => entry.id === CATEGORY_ID);
  if (!prize || !category) throw new Error(`Missing ${PRIZE_ID} / ${CATEGORY_ID} entry in sources/prizes.json`);

  const fileArgIndex = process.argv.indexOf("--wikitext");
  const wikitext = fileArgIndex >= 0 && process.argv[fileArgIndex + 1]
    ? await fs.readFile(process.argv[fileArgIndex + 1], "utf8")
    : await fetchMediaWikiWikitext(SOURCE_PAGE);

  const records = parseNebulaAwardRecords(prize, category, wikitext);
  const summary = summarizeRecords(records);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/nebula-award.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    ...summary,
  });
  console.log(`Imported ${records.length} Nebula Award for Best Novel records (${summary.yearRange}).`, summary.statuses);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
