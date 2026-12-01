import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { RawAwardRecord } from "../../lib/award-records";
import { fetchMediaWikiWikitext, readPrizeRegistry, writeRawAwardRecords } from "./helpers";
import { parseNationalBookAwards } from "./national-book-awards";

const PRIZE_ID = "national-book-awards";
const CATEGORY_ID = "national-book-awards-fiction";
const OUTPUT_FILE = "national-book-awards-fiction.json";
const SOURCE_PAGE = "National_Book_Award_for_Fiction";

function readArg(flag: string) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function statusSort(status: RawAwardRecord["status"]) {
  if (status === "winner" || status === "co_winner") return 1;
  if (status === "finalist") return 2;
  if (status === "honorable_mention") return 3;
  return 9;
}

async function main() {
  const registry = await readPrizeRegistry();
  const prize = registry.find((entry) => entry.id === PRIZE_ID);
  const category = prize?.categories.find((entry) => entry.id === CATEGORY_ID);
  if (!prize || !category) {
    throw new Error(`Missing ${PRIZE_ID} / ${CATEGORY_ID} entry in sources/prizes.json`);
  }

  const localPath = readArg("--wikitext");
  const wikitext = localPath
    ? await fs.readFile(localPath, "utf8")
    : await fetchMediaWikiWikitext(SOURCE_PAGE);

  const records = parseNationalBookAwards(prize, category, wikitext).map((record) => ({
    ...record,
    bookType: "fiction" as const,
  }));
  records.sort(
    (a, b) =>
      a.categoryName.localeCompare(b.categoryName) ||
      b.year - a.year ||
      statusSort(a.status) - statusSort(b.status) ||
      a.title.localeCompare(b.title),
  );

  if (!records.length) {
    throw new Error("National Book Award for Fiction parser returned 0 records.");
  }

  const byStatus = (status: RawAwardRecord["status"]) => records.filter((r) => r.status === status).length;
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/national-book-awards-fiction.ts",
    source: category.sourceLabel,
    records: records.length,
    winners: byStatus("winner") + byStatus("co_winner"),
    finalists: byStatus("finalist"),
    yearRange: `${Math.min(...records.map((r) => r.year))}-${Math.max(...records.map((r) => r.year))}`,
  });

  console.log(
    `Imported ${records.length} National Book Award for Fiction records ` +
    `(${byStatus("winner")} winners, ${byStatus("co_winner")} co-winners, ${byStatus("finalist")} finalists).`,
  );
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
