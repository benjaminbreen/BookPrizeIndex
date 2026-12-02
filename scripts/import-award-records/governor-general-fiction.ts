import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import { fetchMediaWikiWikitext, readPrizeRegistry, writeRawAwardRecords } from "./helpers";
import { parseGovernorGeneral } from "./governor-general";

const PRIZE_ID = "governor-generals-literary-awards";
const CATEGORY_ID = "governor-generals-english-fiction";
const OUTPUT_FILE = "governor-general-fiction.json";
const SOURCE_PAGE = "Governor General's Award for English-language fiction";

/**
 * The fiction page uses the same decade tables as the non-fiction page (winners
 * highlighted #FAEB86, finalists unhighlighted from 1979 onward) but its tables
 * carry no caption, so they are selected by their Year/Author/Title header row.
 */
export function isFictionDecadeTable(table: string) {
  return /^!\s*Year\s*$/im.test(table) && /^!.*\|\s*Author\s*$/im.test(table) && /^!.*\|\s*Title\s*$/im.test(table);
}

export function parseGovernorGeneralFictionRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  return parseGovernorGeneral(prize, category, wikitext, { tableFilter: isFictionDecadeTable })
    .map((record) => ({
      ...record,
      // Co-authors are sometimes comma-separated ("[[Kent Monkman]], [[Gisèle Gordon]]").
      authors: record.authors.flatMap(splitCommaSeparatedNames),
      bookType: category.bookType ?? "fiction",
    }))
    .sort((a, b) => b.year - a.year || statusSort(a.status) - statusSort(b.status) || a.title.localeCompare(b.title));
}

/** Splits "First Last, First Last" only when every part is a multi-word name (so "Smith, Jr." stays whole). */
export function splitCommaSeparatedNames(author: string) {
  const parts = author.split(/\s*,\s*/).map((part) => part.trim()).filter(Boolean);
  return parts.length > 1 && parts.every((part) => /\S\s+\S/.test(part)) ? parts : [author];
}

function statusSort(status: RawAwardRecord["status"]) {
  if (status === "winner" || status === "co_winner") return 1;
  if (status === "finalist") return 2;
  return 9;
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

  const records = parseGovernorGeneralFictionRecords(prize, category, wikitext);
  const years = records.map((record) => record.year);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/governor-general-fiction.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    notes: "Winners are the highlighted rows in each decade table; unhighlighted rows are finalists, listed from 1979 onward (none for 1981). Years marked 'No award presented' produce no rows. The 1968 tie is normalized as co-winners.",
    winners: records.filter((r) => r.status === "winner" || r.status === "co_winner").length,
    finalists: records.filter((r) => r.status === "finalist").length,
    yearRange: years.length ? `${Math.min(...years)}-${Math.max(...years)}` : "none",
  });

  console.log(`Imported ${records.length} Governor General's Award for English-language fiction records.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
