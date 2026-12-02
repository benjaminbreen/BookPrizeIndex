import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import {
  fetchMediaWikiWikitext,
  isLikelyTitle,
  normalizeAuthorList,
  readPrizeRegistry,
  slugify,
  writeRawAwardRecords,
} from "./helpers";
import { parseAwardRowsFromWikitable } from "./wikitable";

const PRIZE_ID = "orwell-prize";
const CATEGORY_ID = "orwell-political-fiction";
const OUTPUT_FILE = "orwell-political-fiction.json";
const SOURCE_PAGE = "Orwell Prize";
const SECTION_START = "===The Orwell Prize for Political Fiction";
const SECTION_END = "===The Orwell Prize for Political Writing";

/**
 * Parses the Political Fiction table (2019 onward) on the Wikipedia Orwell Prize
 * article: Year | Author | Title | Result | Ref, with Result and Ref spanning the
 * shortlist rows. Shortlisted books use the "shortlist" status, matching the
 * existing Orwell Political Writing importer.
 */
export function parseOrwellPoliticalFictionRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const start = wikitext.indexOf(SECTION_START);
  if (start < 0) throw new Error(`Missing section: ${SECTION_START}`);
  const end = wikitext.indexOf(SECTION_END, start);
  const section = wikitext.slice(start, end > start ? end : undefined);

  const records: RawAwardRecord[] = [];
  for (const row of parseAwardRowsFromWikitable(section)) {
    if (!isLikelyTitle(row.title)) continue;
    const status: RawAwardRecord["status"] | undefined = /winner/i.test(row.result)
      ? "winner"
      : /shortlist|finalist/i.test(row.result) ? "shortlist" : undefined;
    if (!status) continue;
    const key = `${row.year}:${slugify(row.title)}`;
    if (records.some((record) => `${record.year}:${slugify(record.title)}` === key)) continue;
    records.push({
      awardId: prize.id,
      awardName: prize.name,
      categoryId: category.id,
      categoryName: category.name,
      bookType: category.bookType ?? "fiction",
      year: row.year,
      status,
      title: row.title,
      authors: normalizeAuthorList(row.author),
      sourceUrl: category.sourceUrl,
      sourceLabel: category.sourceLabel,
      sourceConfidence: category.sourceConfidence,
      notes: category.officialUrl ? `Official awards URL: ${category.officialUrl}` : undefined,
    });
  }

  const winnersByYear = new Map<number, number>();
  for (const record of records) {
    if (record.status === "winner") winnersByYear.set(record.year, (winnersByYear.get(record.year) ?? 0) + 1);
  }
  return records
    .map((record): RawAwardRecord => (
      record.status === "winner" && (winnersByYear.get(record.year) ?? 0) > 1 ? { ...record, status: "co_winner" } : record
    ))
    .sort((a, b) => b.year - a.year || statusRank(a.status) - statusRank(b.status) || a.title.localeCompare(b.title));
}

function statusRank(status: RawAwardRecord["status"]) {
  if (status === "winner" || status === "co_winner") return 1;
  if (status === "shortlist") return 2;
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

  const records = parseOrwellPoliticalFictionRecords(prize, category, wikitext);
  const years = records.map((record) => record.year);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/orwell-political-fiction.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    notes: "Winners and shortlisted books from the Orwell Prize for Political Fiction table (2019 onward).",
    winners: records.filter((r) => r.status === "winner" || r.status === "co_winner").length,
    shortlisted: records.filter((r) => r.status === "shortlist").length,
    yearRange: years.length ? `${Math.min(...years)}-${Math.max(...years)}` : "none",
  });
  console.log(`Imported ${records.length} Orwell Prize for Political Fiction records.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
