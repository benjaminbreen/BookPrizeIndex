import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord, RawAwardRecordStatus } from "../../lib/award-records";
import {
  cleanText,
  decodeHtmlEntities,
  fetchHtml,
  fetchMediaWikiWikitext,
  isLikelyTitle,
  normalizeAuthorList,
  readPrizeRegistry,
  slugify,
  wikiToPlainText,
  writeRawAwardRecords,
} from "./helpers";
import { extractWikitables, parseWikitableRows, stripWikiNotes } from "./wikitable";

const PRIZE_ID = "pen-hemingway-award";
const CATEGORY_ID = "pen-hemingway-award";
const OUTPUT_FILE = "pen-hemingway-award.json";
const SOURCE_PAGE = "PEN/Hemingway_Award_for_Debut_Novel";

type OfficialPage = {
  /** The page cited as the record's source. */
  sourceUrl: string;
  sourceLabel: string;
  /** Where the importer fetches the page's HTML (pen.org refuses scripted requests with 403). */
  fetchUrl: string;
  /** The live page the capture was taken from. */
  livePage: string;
};

/**
 * Rows the importer does not take from Wikipedia because the Wikipedia row is
 * faulty. Matched on year, source title and the author as Wikipedia renders it,
 * so a corrected Wikipedia row is imported as normal again. When `officialPage`
 * is set and its HTML is supplied, the row is rebuilt from that page instead.
 */
export const EXCLUDED_SOURCE_ROWS: Array<{ year: number; title: string; author: string; reason: string; officialPage?: OfficialPage }> = [
  {
    year: 2024,
    title: "Countries of Origin",
    author: "Fuentes Javier",
    reason: "the source's name template has first and last name in swapped slots and renders the winner as \"Fuentes Javier\"",
    officialPage: {
      sourceUrl: "https://web.archive.org/web/20241221122300/https://pen.org/literary-awards/pen-hemingway-award/",
      sourceLabel: "PEN America: PEN/Hemingway Award for Debut Novel (Wayback Machine capture, 21 December 2024)",
      fetchUrl: "https://web.archive.org/web/20241221122300id_/https://pen.org/literary-awards/pen-hemingway-award/",
      livePage: "https://pen.org/literary-awards/pen-hemingway-award/",
    },
  },
];

export type PenHemingwayParseResult = {
  records: RawAwardRecord[];
  excluded: Array<{ year: number; title: string; author: string; reason: string }>;
};

/**
 * Reads one year's winner from a PEN America award page: the block after the
 * `<h2>YEAR Award</h2>` heading has the judges, then the winner as
 * `<p><strong><em>Title, </em>Author (Publisher)</strong></p>`.
 */
export function parsePenAmericaAwardPage(html: string, year: number) {
  const heading = new RegExp(`<h2[^>]*>\\s*${year} Award\\s*</h2>`, "i").exec(html);
  if (!heading) return undefined;
  const block = html.slice(heading.index + heading[0].length, heading.index + heading[0].length + 4000);
  const winner = block.match(/<p>\s*<strong>\s*<em>([\s\S]*?)<\/em>([\s\S]*?)<\/strong>\s*<\/p>/i);
  if (!winner) return undefined;
  const title = cleanText(decodeHtmlEntities(winner[1].replace(/<[^>]+>/g, ""))).replace(/,$/, "").trim();
  const byline = cleanText(decodeHtmlEntities(winner[2].replace(/<[^>]+>/g, "")));
  const match = byline.match(/^(.+?)\s*\(([^)]+)\)$/);
  const authors = normalizeAuthorList(match ? match[1] : byline);
  if (!title || !authors.length) return undefined;
  return { title, authors, ...(match ? { publisher: match[2].trim() } : {}) };
}

/**
 * Parses the two "Winners" tables. The 1976-1999 table (Year, Author, Title,
 * Ref.) lists only the winner. The 2000-present table adds a Result column:
 * Winner, Finalist, Runner-Up, or Honorable mention. Runner-Up has no status of
 * its own in the catalog, so it maps to "finalist" with the source term kept in
 * notes.
 */
export function parsePenHemingwayAward(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
  /** HTML of official pages, keyed by `officialPage.fetchUrl`. */
  officialPages: Map<string, string> = new Map(),
): PenHemingwayParseResult {
  const start = wikitext.search(/==\s*Winners\s*==/i);
  if (start === -1) throw new Error("Could not find the PEN/Hemingway Award winners section.");
  const rest = wikitext.slice(start);
  const end = rest.slice(2).search(/\n==\s*[^=]/);
  const section = stripWikiNotes(end === -1 ? rest : rest.slice(0, end + 2));

  const result: PenHemingwayParseResult = { records: [], excluded: [] };
  for (const table of extractWikitables(section)) {
    const headerLine = table.split(/\n\|-/)[0];
    const hasResultColumn = /^!\s*Result\s*$/im.test(headerLine);
    let year: number | undefined;
    for (const row of parseWikitableRows(table)) {
      const cells = [...row.cells];
      if (!cells.length) continue;
      if (cells[0].header) {
        const match = plain(cells[0].text).match(/^(\d{4})$/);
        if (!match) continue; // column header row
        year = Number(match[1]);
        cells.shift();
      }
      if (!year || cells.length < 2) continue;
      const authors = normalizeAuthorList(plain(cells[0].text));
      const title = plain(cells[1].text).replace(/^["“](.+)["”]$/, "$1");
      const resultText = hasResultColumn ? plain(cells[2]?.text ?? "") : "Winner";
      if (!authors.length || !isLikelyTitle(title)) {
        throw new Error(`PEN/Hemingway Award ${year}: row without an author or title.`);
      }
      const status = mapStatus(resultText, year, title);
      const exclusion = EXCLUDED_SOURCE_ROWS.find(
        (entry) => entry.year === year && entry.title === title && entry.author === authors.join("; "),
      );
      if (exclusion) {
        const page = exclusion.officialPage;
        const html = page ? officialPages.get(page.fetchUrl) : undefined;
        const official = html ? parsePenAmericaAwardPage(html, year) : undefined;
        if (page && official && slugify(official.title) === slugify(title) && status === "winner") {
          result.records.push({
            awardId: prize.id,
            awardName: prize.name,
            categoryId: category.id,
            categoryName: category.name,
            bookType: "fiction",
            year,
            status,
            title: official.title,
            authors: official.authors,
            ...(official.publisher ? { publisher: official.publisher } : {}),
            sourceUrl: page.sourceUrl,
            sourceLabel: page.sourceLabel,
            sourceConfidence: "official",
            notes:
              `Taken from PEN America's award page (${page.livePage}, read from its Wayback Machine capture because pen.org refuses scripted requests) ` +
              `because the Wikipedia list renders this winner's name as "${authors.join("; ")}".`,
          });
          continue;
        }
        result.excluded.push({ year, title, author: authors.join("; "), reason: exclusion.reason });
        continue;
      }
      result.records.push({
        awardId: prize.id,
        awardName: prize.name,
        categoryId: category.id,
        categoryName: category.name,
        bookType: "fiction",
        year,
        status,
        title,
        authors,
        sourceUrl: category.sourceUrl,
        sourceLabel: category.sourceLabel,
        sourceConfidence: category.sourceConfidence,
        ...(/^runner-?up$/i.test(resultText) ? { notes: "Source result: Runner-Up." } : {}),
      });
    }
  }

  const seen = new Set<string>();
  for (const record of result.records) {
    const key = `${record.year}:${slugify(record.title)}`;
    if (seen.has(key)) throw new Error(`Duplicate PEN/Hemingway Award row: ${record.year} ${record.title}`);
    seen.add(key);
  }
  const rank: Record<string, number> = { winner: 0, finalist: 1, honorable_mention: 2 };
  result.records.sort(
    (a, b) => b.year - a.year || (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || a.title.localeCompare(b.title),
  );
  return result;
}

function mapStatus(resultText: string, year: number, title: string): RawAwardRecordStatus {
  if (/^winner$/i.test(resultText)) return "winner";
  if (/^finalist$/i.test(resultText)) return "finalist";
  if (/^runner-?up$/i.test(resultText)) return "finalist";
  if (/^honou?rable mention$/i.test(resultText)) return "honorable_mention";
  throw new Error(`PEN/Hemingway Award ${year} ${title}: unknown result "${resultText}".`);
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

  const officialPages = new Map<string, string>();
  for (const page of EXCLUDED_SOURCE_ROWS.flatMap((entry) => (entry.officialPage ? [entry.officialPage] : []))) {
    try {
      officialPages.set(page.fetchUrl, await fetchHtml(page.fetchUrl));
    } catch (error) {
      console.warn(`Could not fetch ${page.fetchUrl}; that row stays out. ${(error as Error).message}`);
    }
  }

  const { records, excluded } = parsePenHemingwayAward(prize, category, wikitext, officialPages);
  if (!records.length) throw new Error(`Parser for ${PRIZE_ID} returned 0 records.`);
  const years = records.map((record) => record.year);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/pen-hemingway-award.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    records: records.length,
    winners: records.filter((r) => r.status === "winner").length,
    finalists: records.filter((r) => r.status === "finalist" && !r.notes).length,
    runnersUp: records.filter((r) => r.notes === "Source result: Runner-Up.").length,
    honorableMentions: records.filter((r) => r.status === "honorable_mention").length,
    officialRows: records.filter((r) => r.sourceConfidence === "official").map((r) => `${r.year} ${r.title}`),
    excludedSourceRows: excluded,
    yearRange: `${Math.min(...years)}-${Math.max(...years)}`,
  });
  console.log(`Imported ${records.length} ${prize.name} records into ${OUTPUT_FILE}.`);
  for (const row of excluded) console.log(`Left out ${row.year} ${row.title} (${row.author}): ${row.reason}.`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
