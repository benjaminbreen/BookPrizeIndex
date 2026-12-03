import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import {
  cleanText,
  fetchMediaWikiWikitext,
  isLikelyTitle,
  normalizeAuthorList,
  readPrizeRegistry,
  slugify,
  wikiToPlainText,
  writeRawAwardRecords,
} from "./helpers";
import { extractWikitables, parseWikitableRows, stripWikiNotes } from "./wikitable";

const PRIZE_ID = "goldsmiths-prize";
const CATEGORY_ID = "goldsmiths-prize";
const OUTPUT_FILE = "goldsmiths-prize.json";
const SOURCE_PAGE = "Goldsmiths Prize";

type GoldsmithsStatus = "winner" | "shortlist";

const BLUE_RIBBON = /\{\{\s*blue ribbon\s*\}\}/i;

/**
 * Parses the "Shortlisted and winning books" table on the Wikipedia Goldsmiths
 * Prize page: Year (rowspanned header), Author, Novel, Publisher, Notes. The
 * page's key marks the winner with a {{blue ribbon}} and a light-yellow
 * background; every other row is "shortlisted".
 */
export function parseGoldsmithsPrizeRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const table = extractWikitables(stripWikiNotes(wikitext)).find((candidate) =>
    /\|\+\s*Shortlisted and winning books/i.test(candidate),
  );
  if (!table) throw new Error("Could not find the Goldsmiths Prize shortlisted and winning books table.");

  const records: RawAwardRecord[] = [];
  let year: number | undefined;
  for (const row of parseWikitableRows(table)) {
    const cells = [...row.cells];
    if (!cells.length) continue;
    if (cells[0].header) {
      const match = plain(cells[0].text).match(/^(\d{4})\b/);
      if (!match) continue; // column header row
      year = Number(match[1]);
      cells.shift();
    }
    if (!year || cells.length < 2) continue;

    const status: GoldsmithsStatus = BLUE_RIBBON.test(cells[0].text) ? "winner" : "shortlist";
    const authors = normalizeAuthorList(plain(cells[0].text.replace(BLUE_RIBBON, "")));
    const title = plain(cells[1].text).replace(/^["“](.+)["”]$/, "$1");
    const publisher = cells[2] ? plain(cells[2].text) : "";
    if (!authors.length || !isLikelyTitle(title)) continue;
    records.push({
      awardId: prize.id,
      awardName: prize.name,
      categoryId: category.id,
      categoryName: category.name,
      bookType: category.bookType ?? prize.bookType ?? "fiction",
      year,
      status,
      title,
      authors,
      ...(publisher ? { publisher } : {}),
      sourceUrl: category.sourceUrl,
      sourceLabel: category.sourceLabel,
      sourceConfidence: category.sourceConfidence,
    });
  }

  const seen = new Set<string>();
  const winnersByYear = new Map<number, number>();
  for (const record of records) {
    const key = `${record.year}:${slugify(record.title)}`;
    if (seen.has(key)) throw new Error(`Duplicate Goldsmiths Prize row: ${record.year} ${record.title}`);
    seen.add(key);
    if (record.status === "winner") winnersByYear.set(record.year, (winnersByYear.get(record.year) ?? 0) + 1);
  }
  for (const recordYear of new Set(records.map((record) => record.year))) {
    const count = winnersByYear.get(recordYear) ?? 0;
    if (count !== 1) throw new Error(`Goldsmiths Prize ${recordYear} has ${count} winners marked; expected exactly one.`);
  }

  return records.sort(
    (a, b) => b.year - a.year || (a.status === "winner" ? 0 : 1) - (b.status === "winner" ? 0 : 1) || a.title.localeCompare(b.title),
  );
}

function plain(input: string) {
  return cleanText(wikiToPlainText(input));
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

  const records = parseGoldsmithsPrizeRecords(prize, category, wikitext);
  if (!records.length) throw new Error(`Parser for ${PRIZE_ID} returned 0 records.`);
  const years = records.map((record) => record.year);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/goldsmiths-prize.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    records: records.length,
    winners: records.filter((r) => r.status === "winner").length,
    shortlisted: records.filter((r) => r.status === "shortlist").length,
    yearRange: `${Math.min(...years)}-${Math.max(...years)}`,
  });
  console.log(`Imported ${records.length} ${prize.name} records into ${OUTPUT_FILE}.`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
