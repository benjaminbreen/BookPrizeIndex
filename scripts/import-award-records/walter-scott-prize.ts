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

const PRIZE_ID = "walter-scott-prize";
const CATEGORY_ID = "walter-scott-prize";
const OUTPUT_FILE = "walter-scott-prize.json";
const SOURCE_PAGE = "Walter_Scott_Prize";

type WalterScottStatus = "winner" | "shortlist";
type PartialRecord = Omit<RawAwardRecord, "status"> & { status: WalterScottStatus };

/**
 * Parses the single "Recipients" table: Year (rowspanned header), Author, Title,
 * Story and setting, Result (rowspanned), Ref. The winner opens each year group
 * and the shortlist follows under one rowspanned "Shortlist" cell.
 */
export function parseWalterScottPrizeRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const start = wikitext.search(/==\s*Recipients\s*==/i);
  if (start === -1) throw new Error("Could not find the Walter Scott Prize recipients section.");
  const rest = wikitext.slice(start);
  const end = rest.slice(2).search(/\n==\s*[^=]/);
  const section = stripWikiNotes(end === -1 ? rest : rest.slice(0, end + 2));

  const records: PartialRecord[] = [];
  for (const table of extractWikitables(section)) {
    let year: number | undefined;
    let status: WalterScottStatus | undefined;
    for (const row of parseWikitableRows(table)) {
      const cells = [...row.cells];
      if (!cells.length) continue;
      if (cells[0].header) {
        const match = plain(cells[0].text).match(/^(\d{4})\b/);
        if (!match) continue;
        year = Number(match[1]);
        status = undefined;
        cells.shift();
      }
      if (!year || cells.length < 2) continue;
      if (cells[3]) {
        const parsed = parseStatus(plain(cells[3].text));
        if (parsed) status = parsed;
      }
      if (!status) {
        throw new Error(`Walter Scott Prize ${year} row has no result: ${cells.map((cell) => cell.text).join(" | ")}`);
      }
      const authors = normalizeAuthorList(plain(cells[0].text));
      const title = plain(cells[1].text).replace(/^["“](.+)["”]$/, "$1");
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
        sourceUrl: category.sourceUrl,
        sourceLabel: category.sourceLabel,
        sourceConfidence: category.sourceConfidence,
      });
    }
  }

  const seen = new Set<string>();
  const winnersPerYear = new Map<number, number>();
  for (const record of records) {
    const key = `${record.year}:${slugify(record.title)}`;
    if (seen.has(key)) throw new Error(`Duplicate Walter Scott Prize row: ${record.year} ${record.title}`);
    seen.add(key);
    if (record.status === "winner") winnersPerYear.set(record.year, (winnersPerYear.get(record.year) ?? 0) + 1);
  }
  return records
    .map((record): RawAwardRecord => ({
      ...record,
      status: record.status === "winner" && (winnersPerYear.get(record.year) ?? 0) > 1 ? "co_winner" : record.status,
    }))
    .sort((a, b) => b.year - a.year || statusRank(a.status) - statusRank(b.status) || a.title.localeCompare(b.title));
}

function plain(input: string) {
  return cleanText(wikiToPlainText(input));
}

function parseStatus(input: string): WalterScottStatus | undefined {
  if (/^(?:joint )?winner\b/i.test(input)) return "winner";
  if (/^shortlist/i.test(input)) return "shortlist";
  return undefined;
}

function statusRank(status: RawAwardRecord["status"]) {
  if (status === "winner" || status === "co_winner") return 1;
  if (status === "shortlist") return 2;
  return 9;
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

  const records = parseWalterScottPrizeRecords(prize, category, wikitext);
  if (!records.length) throw new Error(`Parser for ${PRIZE_ID} returned 0 records.`);
  const years = records.map((record) => record.year);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/walter-scott-prize.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    records: records.length,
    winners: records.filter((r) => r.status === "winner" || r.status === "co_winner").length,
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
