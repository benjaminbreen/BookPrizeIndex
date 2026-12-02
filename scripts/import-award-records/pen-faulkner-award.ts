import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import { fetchMediaWikiWikitext, isLikelyTitle, readPrizeRegistry, writeRawAwardRecords } from "./helpers";
import {
  authorCellText,
  cleanTitleText,
  extractWikitableSources,
  extractYear,
  findColumn,
  hasWinnerBackground,
  finalizeAwardRecords,
  parseWikitableGrid,
  splitAuthorsAndTranslators,
  summarizeRecords,
  type GridAwardEntry,
} from "./wikitable-grid";

const PRIZE_ID = "pen-faulkner-award";
const CATEGORY_ID = "pen-faulkner-fiction";
const OUTPUT_FILE = "pen-faulkner-award.json";
const SOURCE_PAGE = "PEN/Faulkner Award for Fiction";

/**
 * The Wikipedia page splits the award into one table per decade
 * (Year | Author | Title | Result | Ref). Year cells span every row of a year.
 */
export function parsePenFaulknerFictionRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const entries: GridAwardEntry[] = [];
  const tables = extractWikitableSources(wikitext)
    .map(parseWikitableGrid)
    .filter((table) => findColumn(table.headers, /^author/) >= 0 && findColumn(table.headers, /^result/) >= 0);
  if (!tables.length) throw new Error("Could not find PEN/Faulkner Award for Fiction tables.");

  for (const table of tables) {
    const yearColumn = findColumn(table.headers, /^year/);
    const authorColumn = findColumn(table.headers, /^author/);
    const titleColumn = findColumn(table.headers, /^title/);
    const resultColumn = findColumn(table.headers, /^result/);

    for (const row of table.rows) {
      const year = extractYear(row.cells[yearColumn]?.text ?? "");
      const result = row.cells[resultColumn]?.text ?? "";
      const title = cleanTitleText(row.cells[titleColumn]?.text ?? "");
      const { authors, translators } = splitAuthorsAndTranslators(authorCellText(row.cells[authorColumn]));
      if (!year || !authors.length || !isLikelyTitle(title)) continue;
      // The table lists only winners and shortlisted books; a few shortlist rows leave Result blank.
      const status = /winner/i.test(result) || (!result && hasWinnerBackground(row.attrs))
        ? "winner"
        : /short ?list|finalist/i.test(result) || !result ? "shortlist" : undefined;
      if (!status) throw new Error(`Unrecognized PEN/Faulkner result "${result}" for ${year} ${title}`);
      entries.push({ year, status, title, authors, translators });
    }
  }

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

  const records = parsePenFaulknerFictionRecords(prize, category, wikitext);
  const summary = summarizeRecords(records);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/pen-faulkner-award.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    ...summary,
  });
  console.log(`Imported ${records.length} PEN/Faulkner Award for Fiction records (${summary.yearRange}).`, summary.statuses);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
