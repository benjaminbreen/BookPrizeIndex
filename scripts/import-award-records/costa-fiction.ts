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
  stripCellAttributes,
  wikiToPlainText,
  writeRawAwardRecords,
} from "./helpers";

const PRIZE_ID = "costa-book-awards";
const OUTPUT_FILE = "costa-fiction.json";

type CostaFictionStatus = "winner" | "finalist";
type PartialRecord = Omit<RawAwardRecord, "status"> & { status: CostaFictionStatus };

export type CostaFictionSource = {
  categoryId: string;
  pageTitle: string;
  /**
   * First award year whose rows belong in a fiction category. The First Novel
   * page also lists 1974 and 1975 winners that are biographies, followed by no
   * award for 1976-1980; those rows are left out rather than labeled as fiction.
   */
  firstFictionYear?: number;
};

export const COSTA_FICTION_SOURCES: CostaFictionSource[] = [
  { categoryId: "costa-novel", pageTitle: "Costa Book Award for Novel" },
  { categoryId: "costa-first-novel", pageTitle: "Costa Book Award for First Novel", firstFictionYear: 1981 },
];

/**
 * Parses the Year | Author | Title | Result | Ref tables on the Costa Novel and
 * First Novel pages. The year cell spans each year's rows and the Result cell
 * spans the shortlist rows, so both carry forward until the next explicit cell.
 * Winners say "Winner" (and sit on a highlighted row); shortlisted books are
 * emitted as finalists, matching the Costa Biography importer.
 */
export function parseCostaFictionRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
  options: { firstFictionYear?: number } = {},
): RawAwardRecord[] {
  const tables = extractWikitables(wikitext).filter((table) => /^!\s*Year\s*$/im.test(table) && /^!\s*Title\s*$/im.test(table));
  if (!tables.length) throw new Error(`Could not find ${category.name} wikitables`);

  const partials: PartialRecord[] = [];
  for (const rawTable of tables) {
    let currentYear: number | undefined;
    let currentStatus: CostaFictionStatus | undefined;

    for (const chunk of stripRefs(rawTable).split(/\n\|-/).slice(1)) {
      const rowStyle = chunk.split("\n")[0] ?? "";
      const cells = parseRowCells(chunk);
      if (!cells.length) continue;

      let cursor = 0;
      const yearCell = cells[0];
      if (yearCell.header) {
        const year = extractYear(wikiToPlainText(stripCellAttributes(yearCell.text)));
        if (!year) continue;
        currentYear = year;
        currentStatus = undefined;
        cursor = 1;
      }
      if (!currentYear) continue;

      const authorCell = cells[cursor]?.text ?? "";
      const titleCell = cells[cursor + 1]?.text ?? "";
      const resultText = wikiToPlainText(stripCellAttributes(cells[cursor + 2]?.text ?? "")).toLowerCase();
      if (/\bwinner\b/.test(resultText)) currentStatus = "winner";
      else if (/shortlist|finalist/.test(resultText)) currentStatus = "finalist";
      else if (/background\s*:\s*(?:lightyellow|#cddeff)/i.test(rowStyle) && cells[0]?.header) currentStatus = "winner";

      const authors = normalizeAuthorList(cleanAuthor(authorCell));
      const title = cleanTitle(titleCell);
      if (!authors.length || !isLikelyTitle(title) || !currentStatus) continue;
      if (options.firstFictionYear && currentYear < options.firstFictionYear) continue;

      addOrMerge(partials, {
        awardId: prize.id,
        awardName: prize.name,
        categoryId: category.id,
        categoryName: category.name,
        bookType: category.bookType ?? "fiction",
        year: currentYear,
        status: currentStatus,
        title,
        authors,
        sourceUrl: category.sourceUrl,
        sourceLabel: category.sourceLabel,
        sourceConfidence: category.sourceConfidence,
        notes: category.officialUrl ? `Official awards URL: ${category.officialUrl}` : undefined,
      });
    }
  }

  return normalizeCoWinners(partials);
}

function extractWikitables(wikitext: string) {
  const tables: string[] = [];
  for (const match of wikitext.matchAll(/\{\|\s*class="?wikitable/g)) {
    const end = wikitext.indexOf("\n|}", match.index);
    if (end !== -1) tables.push(wikitext.slice(match.index, end));
  }
  return tables;
}

function stripRefs(input: string) {
  return input
    .replace(/<ref\b[^>]*\/>/gi, "")
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, "");
}

type Cell = { header: boolean; text: string };

function parseRowCells(chunk: string): Cell[] {
  const lines = chunk.split("\n");
  lines.shift(); // row attributes such as style="background:lightyellow;"
  return lines
    .map((line) => line.trim())
    .filter((line) => /^[!|]/.test(line) && !/^\|[}+]/.test(line))
    .map((line) => ({ header: line.startsWith("!"), text: line.replace(/^[!|]\s*/, "") }));
}

function extractYear(text: string) {
  const match = text.match(/\b(19|20)\d{2}\b/);
  return match ? Number(match[0]) : undefined;
}

function cleanAuthor(cell: string) {
  return cleanText(wikiToPlainText(stripCellAttributes(cell)));
}

function cleanTitle(cell: string) {
  // {{blue ribbon}} marks the overall Costa Book of the Year and is dropped by wikiToPlainText.
  return cleanText(wikiToPlainText(stripCellAttributes(cell)).replace(/^["“](.+)["”]$/, "$1"));
}

function addOrMerge(records: PartialRecord[], record: PartialRecord) {
  const key = `${record.year}:${slugify(record.title)}`;
  const existing = records.find((item) => `${item.year}:${slugify(item.title)}` === key);
  if (!existing) {
    records.push(record);
    return;
  }
  if (record.status === "winner") existing.status = "winner";
  existing.authors = [...new Set([...existing.authors, ...record.authors])];
}

function normalizeCoWinners(records: PartialRecord[]): RawAwardRecord[] {
  const winnersByYear = new Map<number, number>();
  for (const record of records) {
    if (record.status === "winner") winnersByYear.set(record.year, (winnersByYear.get(record.year) ?? 0) + 1);
  }
  return records
    .map((record): RawAwardRecord => (
      record.status === "winner" && (winnersByYear.get(record.year) ?? 0) > 1 ? { ...record, status: "co_winner" } : record
    ))
    .sort((a, b) => b.year - a.year || statusSort(a.status) - statusSort(b.status) || a.title.localeCompare(b.title));
}

function statusSort(status: RawAwardRecord["status"]) {
  if (status === "winner" || status === "co_winner") return 1;
  if (status === "finalist") return 2;
  return 9;
}

function readArg(flag: string) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main() {
  const registry = await readPrizeRegistry();
  const prize = registry.find((entry) => entry.id === PRIZE_ID);
  if (!prize) throw new Error(`Missing ${PRIZE_ID} in sources/prizes.json`);

  const records: RawAwardRecord[] = [];
  const categories = [];
  for (const source of COSTA_FICTION_SOURCES) {
    const category = prize.categories.find((entry) => entry.id === source.categoryId);
    if (!category) throw new Error(`Missing ${source.categoryId} in sources/prizes.json`);
    // Local copies for offline runs: --novel-wikitext <file> / --first-novel-wikitext <file>
    const localFile = readArg(`--${source.categoryId.replace(/^costa-/, "")}-wikitext`);
    const wikitext = localFile ? await fs.readFile(localFile, "utf8") : await fetchMediaWikiWikitext(source.pageTitle);
    const categoryRecords = parseCostaFictionRecords(prize, category, wikitext, source);
    if (!categoryRecords.length) throw new Error(`No rows parsed for ${category.id}`);
    records.push(...categoryRecords);
    const years = categoryRecords.map((record) => record.year);
    categories.push({
      categoryId: category.id,
      categoryName: category.name,
      sourceUrl: category.sourceUrl,
      records: categoryRecords.length,
      winners: categoryRecords.filter((r) => r.status === "winner" || r.status === "co_winner").length,
      finalists: categoryRecords.filter((r) => r.status === "finalist").length,
      yearRange: `${Math.min(...years)}-${Math.max(...years)}`,
    });
  }

  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/costa-fiction.ts",
    source: "MediaWiki wikitables for Costa Book Award for Novel and Costa Book Award for First Novel",
    notes: "Includes the Whitbread era. Shortlisted books are emitted as finalists. First Novel rows before 1981 (the 1974 and 1975 winners listed on that page, both biographies) are excluded.",
    categories,
  });
  for (const category of categories) {
    console.log(`${category.categoryName}: ${category.records} records (${category.yearRange})`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
