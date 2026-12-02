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

const PRIZE_ID = "desmond-elliott-prize";
const CATEGORY_ID = "desmond-elliott-prize";
const OUTPUT_FILE = "desmond-elliott-prize.json";
const SOURCE_PAGE = "Desmond_Elliott_Prize";

type DesmondElliottStatus = "winner" | "shortlist";

/**
 * Parses the "Winners and shortlists" table: Year (rowspanned header), Author,
 * Book, Publisher, Ref. The table has no result column. Each year group opens
 * with the winner on the shaded row that carries the year cell; the remaining
 * rows of the group are the shortlist.
 */
export function parseDesmondElliottPrizeRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const start = wikitext.search(/==\s*Winners and shortlists\s*==/i);
  if (start === -1) throw new Error("Could not find the Desmond Elliott Prize winners and shortlists section.");
  const rest = wikitext.slice(start);
  const end = rest.slice(2).search(/\n==\s*[^=]/);
  const section = stripWikiNotes(end === -1 ? rest : rest.slice(0, end + 2));

  const records: RawAwardRecord[] = [];
  for (const table of extractWikitables(section)) {
    let year: number | undefined;
    for (const row of parseWikitableRows(table)) {
      const cells = [...row.cells];
      if (!cells.length) continue;
      let status: DesmondElliottStatus = "shortlist";
      if (cells[0].header) {
        const match = plain(cells[0].text).match(/^(\d{4})\b/);
        if (!match) continue; // column header row
        year = Number(match[1]);
        if (!/background\s*:\s*#cddeff/i.test(row.attributes)) {
          throw new Error(`Desmond Elliott Prize ${year}: first row of the year is not marked as the winner.`);
        }
        status = "winner";
        cells.shift();
      }
      if (!year || cells.length < 2) continue;
      const authors = normalizeAuthorList(plain(cells[0].text));
      const title = plain(cells[1].text).replace(/^["“](.+)["”]$/, "$1");
      const publisher = cells[2] ? plain(cells[2].text) : "";
      if (!authors.length || !isLikelyTitle(title)) continue;
      records.push({
        awardId: prize.id,
        awardName: prize.name,
        categoryId: category.id,
        categoryName: category.name,
        bookType: category.bookType ?? prize.bookType ?? "fiction",
        year,
        status,
        title,
        authors,
        ...(publisher ? { publisher } : {}),
        sourceUrl: category.sourceUrl,
        sourceLabel: category.sourceLabel,
        sourceConfidence: category.sourceConfidence,
      });
    }
  }

  const seen = new Set<string>();
  for (const record of records) {
    const key = `${record.year}:${slugify(record.title)}`;
    if (seen.has(key)) throw new Error(`Duplicate Desmond Elliott Prize row: ${record.year} ${record.title}`);
    seen.add(key);
  }
  return records.sort(
    (a, b) => b.year - a.year || (a.status === "winner" ? 0 : 1) - (b.status === "winner" ? 0 : 1) || a.title.localeCompare(b.title),
  );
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

  const records = parseDesmondElliottPrizeRecords(prize, category, wikitext);
  if (!records.length) throw new Error(`Parser for ${PRIZE_ID} returned 0 records.`);
  const years = records.map((record) => record.year);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/desmond-elliott-prize.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    records: records.length,
    winners: records.filter((r) => r.status === "winner").length,
    shortlisted: records.filter((r) => r.status === "shortlist").length,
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
