import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import { cleanText, fetchMediaWikiWikitext, isLikelyTitle, readPrizeRegistry, slugify, writeRawAwardRecords } from "./helpers";
import { extractOfficialLonglistLines } from "./carnegie";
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

const PRIZE_ID = "andrew-carnegie-medals";
const CATEGORY_ID = "carnegie-fiction";
const OUTPUT_FILE = "carnegie-fiction.json";
const SOURCE_PAGE = "Andrew Carnegie Medals for Excellence in Fiction and Nonfiction";
const FIRST_YEAR = 2012;

export type OfficialLonglistPage = { year: number; url: string; html: string };

/**
 * Winners and finalists come from the Wikipedia fiction table
 * (Year | Winner | Work | Finalists | Ref); the "Winner" column holds the author
 * and the "Finalists" column holds the result. Fiction longlists come from the
 * official ALA annual pages when they are supplied.
 */
export function parseCarnegieFictionRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
  officialPages: OfficialLonglistPage[] = [],
): RawAwardRecord[] {
  const table = extractWikitableSources(wikitext)
    .map(parseWikitableGrid)
    .find((candidate) => /winners and finalists in fiction/i.test(candidate.caption));
  if (!table) throw new Error("Could not find the Carnegie fiction table.");

  const yearColumn = findColumn(table.headers, /^year/);
  const authorColumn = findColumn(table.headers, /^winner/);
  const titleColumn = findColumn(table.headers, /^work/);
  const resultColumn = findColumn(table.headers, /^finalist|^result/);
  if ([yearColumn, authorColumn, titleColumn, resultColumn].some((index) => index < 0)) {
    throw new Error(`Unexpected Carnegie fiction headers: ${table.headers.join(" | ")}`);
  }

  const entries: GridAwardEntry[] = [];
  for (const row of table.rows) {
    const year = extractYear(row.cells[yearColumn]?.text ?? "");
    const result = row.cells[resultColumn]?.text ?? "";
    if (!year || /no award/i.test(row.cells.map((cell) => cell.text).join(" "))) continue;
    const title = cleanTitleText(row.cells[titleColumn]?.text ?? "");
    const { authors, translators } = splitAuthorsAndTranslators(authorCellText(row.cells[authorColumn]));
    if (!authors.length || !isLikelyTitle(title)) continue;
    const status = /winner/i.test(result) ? "winner" : /finalist/i.test(result) ? "finalist" : undefined;
    if (!status) throw new Error(`Unrecognized Carnegie fiction result "${result}" for ${year} ${title}`);
    entries.push({ year, status, title, authors, translators });
  }

  const ranked = new Set(entries.map((entry) => `${entry.year}:${titleKey(entry.title)}`));
  for (const page of officialPages) {
    for (const item of parseOfficialFictionLonglist(page.html)) {
      if (ranked.has(`${page.year}:${titleKey(item.title)}`)) continue;
      entries.push({
        year: page.year,
        status: "longlist",
        title: item.title,
        authors: item.authors,
        translators: item.translators,
        source: {
          sourceUrl: page.url,
          sourceLabel: `ALA Carnegie Medals ${page.year} annual page`,
          sourceConfidence: "official",
        },
      });
    }
  }

  return finalizeAwardRecords(prize, category, entries);
}

type LonglistItem = { title: string; authors: string[]; translators: string[] };

/**
 * The ALA pages have used three layouts:
 * - 2012–2023: "Lastname, First. [Translated by X.] Title. (Publisher)", one or more per paragraph;
 * - 2024 onward: "Title." / "Lastname, First. [Translated by X.]" / "Published by Publisher".
 * Entries whose author surname is missing from the page are skipped rather than guessed.
 */
export function parseOfficialFictionLonglist(html: string): LonglistItem[] {
  const lines = extractOfficialLonglistLines(html, "fiction")
    .map(decodeAccentEntities)
    .filter((line) => !/^(?:previous|next) element$/i.test(line));
  if (!lines.length) return [];
  return lines.some((line) => /^published by\b/i.test(line)) ? parseTitleFirst(lines) : parseAuthorFirst(lines);
}

function parseTitleFirst(lines: string[]): LonglistItem[] {
  const items: LonglistItem[] = [];
  let group: string[] = [];
  for (const line of lines) {
    if (!/^published by\b/i.test(line)) {
      group.push(line);
      continue;
    }
    const [titleLine, ...rest] = group;
    group = [];
    if (!titleLine || !rest.length) continue;
    const credit = rest.join(" ");
    const translatorMatch = credit.match(/\btranslated by\s+(.+?)\.?\s*$/i);
    const authorText = translatorMatch ? credit.slice(0, translatorMatch.index) : credit;
    const authors = invertAuthorList(authorText);
    const title = cleanLonglistTitle(titleLine);
    if (!authors.length || !isLikelyTitle(title)) continue;
    items.push({ title, authors, translators: translatorMatch ? splitPlainNames(translatorMatch[1]) : [] });
  }
  return items;
}

// Given names: initials only ("T. C."), initials plus a name ("T. Geronimo"), or names
// with an optional trailing initial ("Richard B.") or an inner "St." ("Emily St. John").
// The terminator may be "," on some pages.
const GIVEN_NAME = String.raw`(?:(?:\p{Lu}\.\s?)+\p{L}[\p{L}'’-]+\s*[.,]|(?:\p{Lu}\.\s?)+|\p{L}[\p{L}'’-]+(?:\s+(?:St\.|\p{L}[\p{L}'’.-]*[\p{L}'’-]))*(?:\s+\p{Lu})?\s*[.,])`;
const AUTHOR_FIRST_ENTRY = new RegExp(String.raw`^(\p{Lu}[\p{L}'’ .-]*?),\s*(${GIVEN_NAME})\s*(?:Translated by\s+(.+?)\.\s+(?=[\p{Lu}\d]))?(.+)$`, "u");

function parseAuthorFirst(lines: string[]): LonglistItem[] {
  const stream = cleanText(lines.join(" "));
  const items: LonglistItem[] = [];
  const segments = stream.split(/\([^()]*\)\.?/).map((segment) => cleanText(segment)).filter(Boolean);
  for (const segment of segments) {
    const match = segment.match(AUTHOR_FIRST_ENTRY);
    if (!match) continue;
    const surname = cleanText(match[1]);
    const given = stripTerminalPeriod(match[2].replace(/\s*,\s*$/, ""));
    const title = cleanLonglistTitle(match[4]);
    if (!surname || !isLikelyTitle(title)) continue;
    items.push({
      title,
      authors: [cleanText(`${given} ${surname}`)],
      translators: match[3] ? splitPlainNames(match[3]) : [],
    });
  }
  return items;
}

const COMBINING_MARKS: Record<string, string> = {
  acute: "\u0301",
  grave: "\u0300",
  circ: "\u0302",
  tilde: "\u0303",
  uml: "\u0308",
  ring: "\u030A",
  cedil: "\u0327",
  caron: "\u030C",
};

// The shared HTML decoder knows only a few accented entities; "Ga&euml;l" must become "Gaël".
function decodeAccentEntities(line: string) {
  return line
    .replace(/&([A-Za-z])(acute|grave|circ|tilde|uml|ring|cedil|caron);/g, (_match, base: string, mark: string) => `${base}${COMBINING_MARKS[mark]}`)
    .normalize("NFC");
}

function invertAuthorList(input: string) {
  return stripTerminalPeriod(input)
    .split(/\s+(?:and|&)\s+/)
    .map((part) => {
      // "Reyes, Jr., Ruben" and "Reyes, Ruben, Jr." both become "Ruben Reyes Jr."
      const suffixFirst = part.match(/^([^,]+),\s*(Jr\.?|Sr\.?|II|III|IV),\s*(.+)$/);
      if (suffixFirst) return cleanText(`${suffixFirst[3]} ${suffixFirst[1]} ${suffixFirst[2].replace(/^(Jr|Sr)$/, "$1.")}`);
      const suffixLast = part.match(/^([^,]+),\s*(.+?),\s*(Jr\.?|Sr\.?|II|III|IV)$/);
      if (suffixLast) return cleanText(`${suffixLast[2]} ${suffixLast[1]} ${suffixLast[3].replace(/^(Jr|Sr)$/, "$1.")}`);
      const match = part.match(/^([^,]+),\s*(.+)$/);
      return cleanText(match ? `${match[2]} ${match[1]}` : part);
    })
    .filter(Boolean);
}

/** Drop a sentence-ending period but keep one that closes an initial ("Richard B.", "R.O."). */
function stripTerminalPeriod(input: string) {
  const trimmed = cleanText(input);
  return /(?:^|[\s.])\p{Lu}\.$/u.test(trimmed) ? trimmed : cleanText(trimmed.replace(/\s*\.$/, ""));
}

function splitPlainNames(input: string) {
  return cleanText(input.replace(/\.\s*$/, ""))
    .split(/\s+(?:and|&)\s+|,\s+/)
    .map((name) => cleanText(name))
    .filter(Boolean);
}

function cleanLonglistTitle(input: string) {
  return cleanText(input.replace(/\.+\s*$/, "").replace(/:(?=\S)/g, ": "));
}

function titleKey(title: string) {
  return slugify(title.split(/:\s/)[0] ?? title);
}

async function fetchOfficialPages(): Promise<OfficialLonglistPage[]> {
  const pages: OfficialLonglistPage[] = [];
  const lastYear = new Date().getFullYear() + 1;
  for (let year = FIRST_YEAR; year <= lastYear; year += 1) {
    const url = `https://www.ala.org/carnegie-medals/${year}-winners`;
    const response = await fetch(url, { headers: { "User-Agent": "book-prize-index-importer/0.1 (research dataset builder)" } });
    if (response.status === 404) continue;
    if (!response.ok) throw new Error(`ALA Carnegie request failed for ${url}: ${response.status} ${response.statusText}`);
    pages.push({ year, url, html: await response.text() });
  }
  return pages;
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
  const officialPages = process.argv.includes("--skip-longlists") ? [] : await fetchOfficialPages();

  const records = parseCarnegieFictionRecords(prize, category, wikitext, officialPages);
  const summary = summarizeRecords(records);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/carnegie-fiction.ts",
    source: "Wikipedia Carnegie Medals fiction table for winners and finalists, plus official ALA annual pages for fiction longlists",
    sourceUrl: category.sourceUrl,
    officialPages: officialPages.map((page) => page.url),
    ...summary,
  });
  console.log(`Imported ${records.length} Carnegie Medal fiction records (${summary.yearRange}).`, summary.statuses);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
