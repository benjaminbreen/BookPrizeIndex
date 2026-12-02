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

const PRIZE_ID = "miles-franklin-award";
const CATEGORY_ID = "miles-franklin-award";
const OUTPUT_FILE = "miles-franklin-award.json";
const SOURCE_PAGE = "Miles_Franklin_Award";

type MilesFranklinStatus = "winner" | "shortlist" | "longlist";
type PartialRecord = Omit<RawAwardRecord, "status"> & { status: MilesFranklinStatus };

/**
 * The Wikipedia page has two parts:
 *  - "Winners" tables (old and new dating conventions) listing every winner since 1957,
 *    with publishers and the withheld 1983 award.
 *  - "Nominated works" tables listing winners, shortlists (1987 onward) and longlists
 *    (2005 onward).
 * Rows from both are merged on year + title. Years are kept exactly as the source
 * labels them: up to 1987 the prize carried the year of publication; from 1989 it
 * carries the year of announcement, so no prize is labelled 1988.
 */
export function parseMilesFranklinRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const winnersStart = wikitext.search(/==\s*Winners, old dating convention\s*==/i);
  const nominatedStart = wikitext.search(/==\s*Nominated works\s*==/i);
  if (winnersStart === -1 || nominatedStart === -1) {
    throw new Error("Could not find the Miles Franklin winners and nominated-works sections.");
  }
  const winnersEnd = wikitext.slice(winnersStart).search(/\n==\s*Controversies\s*==/i);
  const winnersSection = winnersEnd === -1
    ? wikitext.slice(winnersStart, nominatedStart)
    : wikitext.slice(winnersStart, winnersStart + winnersEnd);
  const nominatedRest = wikitext.slice(nominatedStart);
  const nominatedEnd = nominatedRest.search(/\n==\s*[^=]/);
  const nominatedSection = nominatedEnd === -1 ? nominatedRest : nominatedRest.slice(0, nominatedEnd);

  const partials: PartialRecord[] = [];
  const base = {
    awardId: prize.id,
    awardName: prize.name,
    categoryId: category.id,
    categoryName: category.name,
    bookType: category.bookType ?? prize.bookType ?? "fiction",
    sourceUrl: category.sourceUrl,
    sourceLabel: category.sourceLabel,
    sourceConfidence: category.sourceConfidence,
  } as const;

  // Winners tables: [Year (header, may be rowspanned)], Author, Title, Publisher, Ref.
  for (const table of extractWikitables(stripWikiNotes(winnersSection))) {
    let year: number | undefined;
    for (const row of parseWikitableRows(table)) {
      const cells = [...row.cells];
      if (cells[0]?.header) {
        const maybeYear = leadingYear(cells[0].text);
        if (maybeYear === undefined) continue; // column header row
        year = maybeYear;
        cells.shift();
      }
      if (!year || cells.length < 2) continue;
      const authorText = plain(cells[0].text);
      if (/withheld|not awarded|no award/i.test(authorText)) continue;
      const title = cleanTitle(cells[1].text);
      const authors = normalizeAuthorList(authorText);
      if (!authors.length || !isLikelyTitle(title)) continue;
      const publisher = cells[2] ? plain(cells[2].text) : "";
      addOrMerge(partials, {
        ...base,
        year,
        status: "winner",
        title,
        authors,
        ...(publisher ? { publisher } : {}),
      });
    }
  }

  // Nominated works tables: [Year (header, rowspanned)], Author, Title, [Result (rowspanned)].
  for (const table of extractWikitables(stripWikiNotes(nominatedSection))) {
    let year: number | undefined;
    let status: MilesFranklinStatus | undefined;
    for (const row of parseWikitableRows(table)) {
      const cells = [...row.cells];
      if (cells[0]?.header) {
        const maybeYear = leadingYear(cells[0].text);
        if (maybeYear === undefined) continue;
        year = maybeYear;
        status = undefined;
        cells.shift();
      }
      if (!year || cells.length < 2) continue;
      if (cells[2]) {
        const parsed = parseStatus(plain(cells[2].text));
        if (!parsed) throw new Error(`Unrecognized Miles Franklin result "${cells[2].text}" in ${year}.`);
        status = parsed;
      }
      if (!status) throw new Error(`Miles Franklin ${year} row has no result: ${cells.map((cell) => cell.text).join(" | ")}`);
      const title = cleanTitle(cells[1].text);
      const authors = normalizeAuthorList(plain(cells[0].text));
      if (!authors.length || !isLikelyTitle(title)) continue;
      addOrMerge(partials, { ...base, year, status, title, authors });
    }
  }

  return normalizeCoWinners(partials);
}

function plain(input: string) {
  return cleanText(wikiToPlainText(input).replace(/[*‡§]+/g, ""));
}

function leadingYear(input: string) {
  const match = plain(input).match(/^(\d{4})\b/);
  return match ? Number(match[1]) : undefined;
}

function cleanTitle(input: string) {
  return plain(input).replace(/^["“](.+)["”]$/, "$1");
}

function parseStatus(input: string): MilesFranklinStatus | undefined {
  const lower = input.toLowerCase();
  if (/^(?:joint )?winner/.test(lower)) return "winner";
  if (/^shortlist/.test(lower)) return "shortlist";
  if (/^longlist/.test(lower)) return "longlist";
  return undefined;
}

function statusRank(status: RawAwardRecord["status"]) {
  if (status === "winner" || status === "co_winner") return 1;
  if (status === "shortlist") return 2;
  if (status === "longlist") return 3;
  return 9;
}

function addOrMerge(records: PartialRecord[], record: PartialRecord) {
  const key = `${record.year}:${slugify(record.title)}`;
  const existing = records.find((item) => `${item.year}:${slugify(item.title)}` === key);
  if (!existing) {
    records.push(record);
    return;
  }
  if (statusRank(record.status) < statusRank(existing.status)) existing.status = record.status;
  const known = new Set(existing.authors.map(slugify));
  for (const author of record.authors) {
    if (!known.has(slugify(author))) existing.authors.push(author);
  }
  if (!existing.publisher && record.publisher) existing.publisher = record.publisher;
}

function normalizeCoWinners(records: PartialRecord[]): RawAwardRecord[] {
  const winnersPerYear = new Map<number, number>();
  for (const record of records) {
    if (record.status === "winner") winnersPerYear.set(record.year, (winnersPerYear.get(record.year) ?? 0) + 1);
  }
  return records
    .map((record): RawAwardRecord => ({
      ...record,
      status: record.status === "winner" && (winnersPerYear.get(record.year) ?? 0) > 1 ? "co_winner" : record.status,
    }))
    .sort((a, b) => b.year - a.year || statusRank(a.status) - statusRank(b.status) || a.title.localeCompare(b.title));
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

  const records = parseMilesFranklinRecords(prize, category, wikitext);
  if (!records.length) throw new Error(`Parser for ${PRIZE_ID} returned 0 records.`);
  const years = records.map((record) => record.year);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/miles-franklin-award.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    records: records.length,
    winners: records.filter((r) => r.status === "winner" || r.status === "co_winner").length,
    shortlisted: records.filter((r) => r.status === "shortlist").length,
    longlisted: records.filter((r) => r.status === "longlist").length,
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
