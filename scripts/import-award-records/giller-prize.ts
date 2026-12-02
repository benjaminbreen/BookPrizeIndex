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
  finalizeAwardRecords,
  parseWikitableGrid,
  splitAuthorsAndTranslators,
  summarizeRecords,
  type GridAwardEntry,
} from "./wikitable-grid";

const PRIZE_ID = "giller-prize";
const CATEGORY_ID = "giller-prize-fiction";
const OUTPUT_FILE = "giller-prize.json";
const SOURCE_PAGE = "Giller Prize";

/**
 * One table per decade: Year | Jury | Author | Book | Result | Ref. Year, jury,
 * and Result cells span several rows, so the grid parser carries them down.
 */
export function parseGillerPrizeRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const tables = extractWikitableSources(wikitext)
    .map(parseWikitableGrid)
    .filter((table) => findColumn(table.headers, /^author/) >= 0 && findColumn(table.headers, /^result/) >= 0);
  if (!tables.length) throw new Error("Could not find Giller Prize nominee tables.");

  const entries: GridAwardEntry[] = [];
  for (const table of tables) {
    const yearColumn = findColumn(table.headers, /^year/);
    const authorColumn = findColumn(table.headers, /^author/);
    const titleColumn = findColumn(table.headers, /^(?:book|title|work)/);
    const resultColumn = findColumn(table.headers, /^result/);

    for (const row of table.rows) {
      const year = extractYear(row.cells[yearColumn]?.text ?? "");
      const title = cleanTitleText(row.cells[titleColumn]?.text ?? "");
      const result = row.cells[resultColumn]?.text ?? "";
      const { authors, translators } = splitAuthorsAndTranslators(authorCellText(row.cells[authorColumn]));
      if (!year || !authors.length || !isLikelyTitle(title)) continue;
      const status = parseGillerStatus(result);
      if (!status) throw new Error(`Unrecognized Giller Prize result "${result}" for ${year} ${title}`);
      entries.push({ year, status, title, authors, translators });
    }
  }

  return finalizeAwardRecords(prize, category, entries);
}

function parseGillerStatus(result: string): RawAwardRecord["status"] | undefined {
  if (/winner/i.test(result)) return "winner";
  if (/short ?list|finalist/i.test(result)) return "shortlist";
  if (/long ?list/i.test(result)) return "longlist";
  return undefined;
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

  const records = parseGillerPrizeRecords(prize, category, wikitext);
  const summary = summarizeRecords(records);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/giller-prize.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    ...summary,
  });
  console.log(`Imported ${records.length} Giller Prize records (${summary.yearRange}).`, summary.statuses);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
