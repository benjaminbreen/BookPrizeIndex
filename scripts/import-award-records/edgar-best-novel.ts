import { pathToFileURL } from "node:url";
import type { RawAwardRecord } from "../../lib/award-records";
import { readPrizeRegistry, writeRawAwardRecords } from "./helpers";
import { fetchEdgarCategoryRecords } from "./edgar-fact-crime";

const PRIZE_ID = "edgar-awards";
const CATEGORY_ID = "edgar-best-novel";
const OUTPUT_FILE = "edgar-best-novel.json";

/**
 * Imports the Edgar Award for Best Novel from the Mystery Writers of America's
 * official category database, using the same table parser as Best Fact Crime.
 */
async function main() {
  const registry = await readPrizeRegistry();
  const prize = registry.find((entry) => entry.id === PRIZE_ID);
  const category = prize?.categories.find((entry) => entry.id === CATEGORY_ID);
  if (!prize || !category) throw new Error(`Missing ${PRIZE_ID} / ${CATEGORY_ID} entry in sources/prizes.json`);

  console.log(`Fetching Edgar Best Novel records from ${category.sourceUrl}...`);
  const records = await fetchEdgarCategoryRecords(prize, category);
  records.sort((a, b) => b.year - a.year || statusSort(a.status) - statusSort(b.status) || a.title.localeCompare(b.title));

  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/edgar-best-novel.ts",
    source: category.sourceLabel,
    notes: "Imports the complete official category database. Rows styled as Edgar winners are winners; the remaining nominated works are normalized as finalists.",
    records: records.length,
    winners: records.filter((record) => record.status === "winner").length,
    finalists: records.filter((record) => record.status === "finalist").length,
    yearRange: yearRange(records),
  });
  console.log(`Imported ${records.length} Edgar Best Novel records (${yearRange(records)}).`);
}

function statusSort(status: RawAwardRecord["status"]) {
  return status === "winner" ? 1 : status === "finalist" ? 2 : 9;
}

function yearRange(records: RawAwardRecord[]) {
  const years = records.map((record) => record.year);
  return years.length ? `${Math.min(...years)}-${Math.max(...years)}` : "unknown";
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
