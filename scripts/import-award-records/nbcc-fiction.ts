import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import { fetchMediaWikiWikitext, readPrizeRegistry, writeRawAwardRecords } from "./helpers";
import { parseNbccCategory } from "./nbcc";

const PRIZE_ID = "national-book-critics-circle-awards";
const CATEGORY_ID = "nbcc-fiction";
const OUTPUT_FILE = "nbcc-fiction.json";
const SOURCE_PAGE = "National_Book_Critics_Circle_Award_for_Fiction";

export function parseNbccFictionRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  return parseNbccCategory(prize, category, wikitext)
    .map((record) => ({
      ...record,
      bookType: category.bookType ?? "fiction",
    }))
    .sort((a, b) => b.year - a.year || statusSort(a.status) - statusSort(b.status) || a.title.localeCompare(b.title));
}

function statusSort(status: RawAwardRecord["status"]) {
  if (status === "winner" || status === "co_winner") return 1;
  if (status === "finalist") return 2;
  if (status === "longlist") return 3;
  return 9;
}

async function main() {
  const registry = await readPrizeRegistry();
  const prize = registry.find((entry) => entry.id === PRIZE_ID);
  if (!prize) throw new Error(`Missing ${PRIZE_ID} in sources/prizes.json`);
  const category = prize.categories.find((entry) => entry.id === CATEGORY_ID);
  if (!category) throw new Error(`Missing ${CATEGORY_ID} in sources/prizes.json`);

  const fileArgIndex = process.argv.indexOf("--wikitext");
  const wikitext = fileArgIndex >= 0 && process.argv[fileArgIndex + 1]
    ? await fs.readFile(process.argv[fileArgIndex + 1], "utf8")
    : await fetchMediaWikiWikitext(SOURCE_PAGE);

  const records = parseNbccFictionRecords(prize, category, wikitext);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/nbcc-fiction.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    winners: records.filter((r) => r.status === "winner" || r.status === "co_winner").length,
    finalists: records.filter((r) => r.status === "finalist").length,
    yearRange: records.length
      ? `${Math.min(...records.map((r) => r.year))}-${Math.max(...records.map((r) => r.year))}`
      : "none",
  });

  console.log(`Imported ${records.length} National Book Critics Circle Award for Fiction records.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
