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

const PRIZE_ID = "kirkus-prize";
const CATEGORY_ID = "kirkus-fiction";
const OUTPUT_FILE = "kirkus-fiction.json";
const SOURCE_PAGE = "Kirkus Prize";

type KirkusFictionStatus = "winner" | "finalist";

/**
 * Parses the "Kirkus Prize for Fiction winners and finalists" table on the
 * Wikipedia Kirkus Prize page: Year (rowspanned header), Author, Book, Result,
 * Ref. The Result cell reads "Winner" on the winner's row and "Finalist" on the
 * first finalist row, rowspanned over the rest of the year. Translators and
 * editors share the author cell, each on its own line with an
 * {{Abbr|tr.|translator}} or {{Abbr|ed.|editor}} tag.
 */
export function parseKirkusFictionRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const table = extractWikitables(stripWikiNotes(wikitext)).find((candidate) =>
    /\|\+\s*Kirkus Prize for Fiction winners and finalists/i.test(candidate),
  );
  if (!table) throw new Error("Could not find the Kirkus Prize for Fiction table.");

  const records: RawAwardRecord[] = [];
  let year: number | undefined;
  let status: KirkusFictionStatus | undefined;
  for (const row of parseWikitableRows(table)) {
    const cells = [...row.cells];
    if (!cells.length) continue;
    if (cells[0].header) {
      const match = plain(cells[0].text).match(/^(\d{4})\b/);
      if (!match) continue; // column header row
      year = Number(match[1]);
      status = undefined;
      cells.shift();
    }
    if (!year || cells.length < 2) continue;

    const result = plain(cells[2]?.text ?? "");
    if (/^winner$/i.test(result)) status = "winner";
    else if (/^finalist$/i.test(result)) status = "finalist";
    else if (result) throw new Error(`Unrecognized Kirkus fiction result "${result}" in ${year}.`);
    if (!status) throw new Error(`Kirkus fiction ${year}: row has no result.`);

    const credits = splitCredits(cells[0].text);
    const title = plain(cells[1].text).replace(/^["“](.+)["”]$/, "$1");
    if (!credits.authors.length || !isLikelyTitle(title)) continue;
    records.push({
      awardId: prize.id,
      awardName: prize.name,
      categoryId: category.id,
      categoryName: category.name,
      bookType: category.bookType ?? "fiction",
      year,
      status,
      title,
      authors: credits.authors,
      ...(credits.translators.length ? { translators: credits.translators } : {}),
      sourceUrl: category.sourceUrl,
      sourceLabel: category.sourceLabel,
      sourceConfidence: category.sourceConfidence,
      ...(credits.editors.length ? { notes: `The source credits ${credits.editors.join(" and ")} as editor.` } : {}),
    });
  }

  const seen = new Set<string>();
  const winnersByYear = new Map<number, number>();
  for (const record of records) {
    const key = `${record.year}:${slugify(record.title)}`;
    if (seen.has(key)) throw new Error(`Duplicate Kirkus fiction row: ${record.year} ${record.title}`);
    seen.add(key);
    if (record.status === "winner") winnersByYear.set(record.year, (winnersByYear.get(record.year) ?? 0) + 1);
  }
  for (const [winnerYear, count] of winnersByYear) {
    if (count > 1) throw new Error(`Kirkus fiction ${winnerYear} has ${count} winners; check the source for a tie.`);
  }

  return records.sort(
    (a, b) => b.year - a.year || statusRank(a.status) - statusRank(b.status) || a.title.localeCompare(b.title),
  );
}

/** Splits an author cell into authors, translators, and editors, one credit per line. */
export function splitCredits(cellText: string) {
  const authors: string[] = [];
  const translators: string[] = [];
  const editors: string[] = [];
  for (const line of cellText.split(/<br\s*\/?>|\n/i)) {
    if (!line.trim()) continue;
    const isTranslator = /\{\{\s*Abbr\s*\|\s*tr\.|\(\s*(?:tr\.|translator)\s*\)/i.test(line);
    const isEditor = /\{\{\s*Abbr\s*\|\s*ed\.|\(\s*(?:ed\.|editor)\s*\)/i.test(line);
    const name = plain(line.replace(/\(\s*\{\{\s*Abbr\s*\|[^{}]*\}\}\s*\)|\(\s*(?:tr\.|ed\.|translator|editor)\s*\)/gi, ""));
    if (!name) continue;
    if (isTranslator) translators.push(...normalizeAuthorList(name));
    else if (isEditor) editors.push(...normalizeAuthorList(name));
    else authors.push(...normalizeAuthorList(name));
  }
  return { authors, translators, editors };
}

function statusRank(status: RawAwardRecord["status"]) {
  return status === "winner" ? 0 : 1;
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

  const records = parseKirkusFictionRecords(prize, category, wikitext);
  if (!records.length) throw new Error(`Parser for ${CATEGORY_ID} returned 0 records.`);
  const years = records.map((record) => record.year);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/kirkus-fiction.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    categories: [{
      categoryId: category.id,
      categoryName: category.name,
      records: records.length,
      winners: records.filter((r) => r.status === "winner").length,
      finalists: records.filter((r) => r.status === "finalist").length,
      yearRange: `${Math.min(...years)}-${Math.max(...years)}`,
    }],
  });
  console.log(`Imported ${records.length} ${prize.name} ${category.name} records into ${OUTPUT_FILE}.`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
