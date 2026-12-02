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

const PRIZE_ID = "anisfield-wolf-book-awards";
const CATEGORY_ID = "anisfield-wolf-fiction";
const OUTPUT_FILE = "anisfield-wolf-fiction.json";
const SOURCE_PAGE = "Anisfield-Wolf Book Award";

/**
 * The official winners archive (used for the nonfiction categories) refuses
 * command-line requests with HTTP 403, so fiction comes from the "Fiction"
 * subsection table on the Wikipedia article: Year | Author | Title | Ref, with
 * the year cell spanning multiple winners in shared years.
 */
export function parseAnisfieldWolfFictionRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const table = fictionTable(wikitext);
  const rows: RawAwardRecord[] = [];
  let currentYear: number | undefined;

  for (const chunk of table.split(/\n\|-/).slice(1)) {
    const cells = chunk
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => /^[!|]/.test(line) && !/^\|[}+-]/.test(line))
      .map((line) => ({ header: line.startsWith("!"), text: line.replace(/^[!|]\s*/, "") }));
    if (!cells.length) continue;

    let cursor = 0;
    if (cells[0].header) {
      const match = wikiToPlainText(stripCellAttributes(cells[0].text)).match(/\b(?:19|20)\d{2}\b/);
      if (!match) continue;
      currentYear = Number(match[0]);
      cursor = 1;
    }
    if (!currentYear) continue;

    const authors = normalizeAuthorList(cleanText(wikiToPlainText(stripCellAttributes(cells[cursor]?.text ?? ""))));
    const title = cleanText(wikiToPlainText(stripCellAttributes(cells[cursor + 1]?.text ?? "")));
    if (!authors.length || !isLikelyTitle(title)) continue;

    rows.push({
      awardId: prize.id,
      awardName: prize.name,
      categoryId: category.id,
      categoryName: category.name,
      bookType: category.bookType ?? "fiction",
      year: currentYear,
      status: "winner",
      title,
      authors,
      sourceUrl: category.sourceUrl,
      sourceLabel: category.sourceLabel,
      sourceConfidence: category.sourceConfidence,
      notes: category.officialUrl ? `Official award URL: ${category.officialUrl}` : undefined,
    });
  }

  const titlesByYear = new Map<number, Set<string>>();
  for (const row of rows) {
    titlesByYear.set(row.year, (titlesByYear.get(row.year) ?? new Set()).add(slugify(row.title)));
  }
  return rows
    .map((row): RawAwardRecord => ((titlesByYear.get(row.year)?.size ?? 0) > 1 ? { ...row, status: "co_winner" } : row))
    .sort((a, b) => b.year - a.year || a.title.localeCompare(b.title));
}

function fictionTable(wikitext: string) {
  const start = wikitext.search(/^===\s*Fiction\s*===\s*$/m);
  if (start < 0) throw new Error("Could not find the Anisfield-Wolf Fiction section");
  const section = wikitext.slice(start);
  const tableStart = section.search(/\{\|\s*class="?wikitable/);
  const nextHeading = section.slice(3).search(/^==/m);
  if (tableStart < 0 || (nextHeading >= 0 && tableStart > nextHeading + 3)) {
    throw new Error("Could not find the Anisfield-Wolf Fiction wikitable");
  }
  const tableEnd = section.indexOf("\n|}", tableStart);
  return section
    .slice(tableStart, tableEnd < 0 ? undefined : tableEnd)
    .replace(/<ref\b[^>]*\/>/gi, "")
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, "");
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

  const records = parseAnisfieldWolfFictionRecords(prize, category, wikitext);
  const years = records.map((record) => record.year);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/anisfield-wolf-fiction.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    notes: "Winners only; the source table lists no shortlists. Years with more than one fiction winner are normalized as co-winners.",
    records: records.length,
    yearRange: years.length ? `${Math.min(...years)}-${Math.max(...years)}` : "none",
  });
  console.log(`Imported ${records.length} Anisfield-Wolf fiction records.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
