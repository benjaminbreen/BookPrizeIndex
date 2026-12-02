import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import {
  cleanText,
  fetchMediaWikiWikitext,
  isLikelyTitle,
  normalizeAuthorList,
  readPrizeRegistry,
  wikiToPlainText,
  writeRawAwardRecords,
} from "./helpers";
import { extractWikitables, parseWikitableRows, stripWikiNotes } from "./wikitable";

/**
 * Imports the Novel of the Year category of the An Post Irish Book Awards.
 *
 * The awards' nonfiction categories come from the anglophone staging pipeline
 * (scripts/import-award-records/anglophone-nonfiction.ts) and live in
 * irish-book-awards.json. This category is written to its own raw file so that
 * file is never touched.
 */

const PRIZE_ID = "irish-book-awards";
const CATEGORY_ID = "irish-novel";
const OUTPUT_FILE = "irish-book-awards-fiction.json";
const SOURCE_PAGE = "Irish_Book_Awards";

/** Labels the page uses for this category; 2025 adds the sponsor's name. */
const NOVEL_LABEL = /^(?:Easons )?Novel of the Year$/i;

/**
 * Parses the per-year tables under "Winners by year". Each table has two
 * columns, Award and Winner, and the Winner cell reads `''Title'' by Author`.
 * The page lists winners only. The 2003–2005 Hughes & Hughes Irish Novel of the
 * Year awards, which predate the Irish Book Awards, are a bulleted list and are
 * not imported.
 */
export function parseIrishNovelOfTheYearRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const start = wikitext.search(/==\s*Winners by year\s*==/i);
  if (start === -1) throw new Error("Could not find the Irish Book Awards winners-by-year section.");
  const rest = wikitext.slice(start);
  const end = rest.slice(2).search(/\n==\s*[^=]/);
  const section = end === -1 ? rest : rest.slice(0, end + 2);

  const records: RawAwardRecord[] = [];
  const parts = section.split(/\n===\s*(\d{4})\s*===\s*\n/);
  for (let i = 1; i < parts.length; i += 2) {
    const year = Number(parts[i]);
    const body = stripWikiNotes(parts[i + 1] ?? "");
    const matches: RawAwardRecord[] = [];
    for (const table of extractWikitables(body)) {
      for (const row of parseWikitableRows(table)) {
        if (row.cells.length < 2 || row.cells[0].header) continue;
        const label = plain(row.cells[0].text);
        if (!NOVEL_LABEL.test(label)) continue;
        const parsed = parseWinnerCell(row.cells[1].text);
        if (!parsed) throw new Error(`Could not parse Irish Book Awards ${year} ${label}: ${row.cells[1].text}`);
        matches.push({
          awardId: prize.id,
          awardName: prize.name,
          categoryId: category.id,
          categoryName: category.name,
          bookType: category.bookType ?? "fiction",
          year,
          status: "winner",
          title: parsed.title,
          authors: parsed.authors,
          sourceUrl: category.sourceUrl,
          sourceLabel: category.sourceLabel,
          sourceConfidence: category.sourceConfidence,
        });
      }
    }
    if (matches.length > 1) {
      for (const match of matches) match.status = "co_winner";
    }
    records.push(...matches);
  }

  return records.sort((a, b) => b.year - a.year || a.title.localeCompare(b.title));
}

function plain(input: string) {
  return cleanText(wikiToPlainText(input));
}

/** `''[[Room (novel)|Room]]'' by [[Emma Donoghue]] ({{Blue ribbon}})` -> title + authors. */
function parseWinnerCell(raw: string) {
  const match = raw.match(/^\s*''(.+?)''\s+by\s+(.+)$/s);
  if (!match) return undefined;
  const title = plain(match[1]).replace(/^["“](.+)["”]$/, "$1");
  const authorText = plain(match[2]).replace(/\(\s*\)/g, "").replace(/\s*\((?:ed\.?|editor)\)\s*$/i, "");
  const authors = normalizeAuthorList(authorText);
  if (!authors.length || !isLikelyTitle(title)) return undefined;
  return { title, authors };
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

  const records = parseIrishNovelOfTheYearRecords(prize, category, wikitext);
  if (!records.length) throw new Error(`Parser for ${PRIZE_ID}/${CATEGORY_ID} returned 0 records.`);
  const years = records.map((record) => record.year);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/irish-book-awards-fiction.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    records: records.length,
    winners: records.length,
    categories: [category.name],
    yearRange: `${Math.min(...years)}-${Math.max(...years)}`,
  });
  console.log(`Imported ${records.length} ${prize.name} ${category.name} records into ${OUTPUT_FILE}.`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
