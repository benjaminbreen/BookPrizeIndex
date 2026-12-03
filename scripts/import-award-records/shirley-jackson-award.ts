import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord, RawAwardRecordStatus } from "../../lib/award-records";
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

const PRIZE_ID = "shirley-jackson-award";
const CATEGORY_ID = "shirley-jackson-award-novel";
const OUTPUT_FILE = "shirley-jackson-award.json";
const SOURCE_PAGE = "Shirley_Jackson_Award_for_Best_Novel";

/**
 * Parses the "Winners and Finalists" table on the Wikipedia page for the
 * Shirley Jackson Award for Best Novel: Year (rowspanned header), Author,
 * Novel, Publisher, Ref. The table has no result column; the page marks each
 * winner with an asterisk after the author name (and shades the row). Every
 * other row is a finalist. A year with two marked rows is a tie (2022).
 */
export function parseShirleyJacksonAwardRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const start = wikitext.search(/==\s*Winners and Finalists\s*==/i);
  if (start === -1) throw new Error("Could not find the Shirley Jackson Award winners and finalists section.");
  const rest = wikitext.slice(start);
  const end = rest.slice(2).search(/\n==\s*[^=]/);
  const section = stripWikiNotes(end === -1 ? rest : rest.slice(0, end + 2));

  const rows: Array<Omit<RawAwardRecord, "status"> & { won: boolean }> = [];
  for (const table of extractWikitables(section)) {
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
      const authorCell = cells[0].text.trim();
      const won = /\*\s*$/.test(authorCell);
      const shaded = /background\s*:\s*lightyellow/i.test(row.attributes);
      if (won !== shaded) {
        throw new Error(`Shirley Jackson Award ${year}: winner asterisk and row shading disagree for ${plain(authorCell)}.`);
      }
      const authors = authorCell
        .replace(/\*\s*$/, "")
        .split(/<br\s*\/?>/i)
        .flatMap((part) => normalizeAuthorList(plain(sortAsSortname(part))));
      const title = plain(cells[1].text);
      const publisher = cells[2] ? plain(cells[2].text) : "";
      if (!authors.length || !isLikelyTitle(title)) continue;
      rows.push({
        awardId: prize.id,
        awardName: prize.name,
        categoryId: category.id,
        categoryName: category.name,
        bookType: "fiction",
        year,
        won,
        title,
        authors,
        ...(publisher ? { publisher } : {}),
        sourceUrl: category.sourceUrl,
        sourceLabel: category.sourceLabel,
        sourceConfidence: category.sourceConfidence,
      });
    }
  }

  const winnersByYear = new Map<number, number>();
  for (const row of rows) if (row.won) winnersByYear.set(row.year, (winnersByYear.get(row.year) ?? 0) + 1);

  const records: RawAwardRecord[] = rows.map(({ won, ...record }) => {
    const status: RawAwardRecordStatus = won ? ((winnersByYear.get(record.year) ?? 0) > 1 ? "co_winner" : "winner") : "finalist";
    return { ...record, status };
  });

  const seen = new Set<string>();
  for (const record of records) {
    const key = `${record.year}:${slugify(record.title)}`;
    if (seen.has(key)) throw new Error(`Duplicate Shirley Jackson Award row: ${record.year} ${record.title}`);
    seen.add(key);
  }
  const rank = (status: string) => (status === "winner" || status === "co_winner" ? 0 : 1);
  return records.sort((a, b) => b.year - a.year || rank(a.status) - rank(b.status) || a.title.localeCompare(b.title));
}

/**
 * One author cell is written `{{sort|Kevin|Wilson|dab=writer}}`: a {{sortname}}
 * call under the wrong template name (dab= only exists on sortname). Read a
 * `sort` template that carries sortname-only parameters as sortname, so the
 * row keeps both name parts given in the source.
 */
export function sortAsSortname(cell: string) {
  return cell.replace(/\{\{\s*sort\s*\|([^{}|]+)\|([^{}|]+)((?:\|[^{}|]*)*)\}\}/gi, (match, first: string, last: string, extra: string) =>
    /\|\s*(?:dab|nolink|link)\s*=/i.test(extra) ? `{{sortname|${first}|${last}}}` : match);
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

  const records = parseShirleyJacksonAwardRecords(prize, category, wikitext);
  if (!records.length) throw new Error(`Parser for ${PRIZE_ID} returned 0 records.`);
  const years = records.map((record) => record.year);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/shirley-jackson-award.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    records: records.length,
    winners: records.filter((r) => r.status === "winner" || r.status === "co_winner").length,
    finalists: records.filter((r) => r.status === "finalist").length,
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
