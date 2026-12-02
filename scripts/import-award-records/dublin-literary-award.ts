import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import { languageCodeFromName } from "../../lib/book-language";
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

const PRIZE_ID = "dublin-literary-award";
const CATEGORY_ID = "dublin-literary-award";
const OUTPUT_FILE = "dublin-literary-award.json";
// "International Dublin Literary Award" redirects here; the API helper does not follow redirects.
const SOURCE_PAGE = "Dublin_Literary_Award";

type DublinStatus = "winner" | "shortlist";
type PartialRecord = Omit<RawAwardRecord, "status"> & { status: DublinStatus };

/**
 * Parses the decade tables under "Winners and shortlists". Columns are
 * Year (rowspanned header), Author, Title (English title, then the original title
 * in <small> for translations), Translator, Language, Result, Ref. A few rows on
 * the page omit the Translator and Language cells, so the Result cell is located
 * by its value rather than by position.
 */
export function parseDublinLiteraryAwardRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const start = wikitext.search(/===\s*Winners and shortlists\s*===/i);
  if (start === -1) throw new Error("Could not find the Dublin Literary Award winners and shortlists section.");
  const rest = wikitext.slice(start);
  const end = rest.search(/\n===?\s*Wins by language\s*===?/i);
  const section = stripWikiNotes(end === -1 ? rest : rest.slice(0, end));

  const records: PartialRecord[] = [];
  for (const table of extractWikitables(section)) {
    let year: number | undefined;
    for (const row of parseWikitableRows(table)) {
      const cells = [...row.cells];
      if (cells[0]?.header) {
        const match = plain(cells[0].text).match(/^(\d{4})\b/);
        if (!match) continue;
        year = Number(match[1]);
        cells.shift();
      }
      if (!year || cells.length < 3) continue;

      const resultIndex = cells.findIndex((cell, index) => index >= 2 && parseStatus(plain(cell.text)) !== undefined);
      if (resultIndex === -1) {
        throw new Error(`Dublin Literary Award ${year} row has no result: ${cells.map((cell) => cell.text).join(" | ")}`);
      }
      const status = parseStatus(plain(cells[resultIndex].text)) as DublinStatus;
      const middle = cells.slice(2, resultIndex).map((cell) => cell.text);
      if (middle.length !== 0 && middle.length !== 2) {
        throw new Error(`Unexpected Dublin Literary Award columns in ${year}: ${cells.map((cell) => cell.text).join(" | ")}`);
      }

      const authors = people(cells[0].text);
      const { title, originalTitle } = splitTitleCell(cells[1].text);
      if (!authors.length || !isLikelyTitle(title)) continue;

      const translators = people(middle[0] ?? "");
      const languageText = plain(middle[1] ?? "");
      const language = resolveLanguage(languageText, { year, title, hasTranslator: translators.length > 0, originalTitle });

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
        ...(translators.length ? { translators } : {}),
        ...(language && language !== "en"
          ? { originalLanguage: language, englishEdition: { status: "confirmed" as const, title } }
          : {}),
        sourceUrl: category.sourceUrl,
        sourceLabel: category.sourceLabel,
        sourceConfidence: category.sourceConfidence,
        ...(originalTitle && language && language !== "en" ? { notes: `Original title: ${originalTitle}` } : {}),
      });
    }
  }

  const seen = new Set<string>();
  for (const record of records) {
    const key = `${record.year}:${slugify(record.title)}`;
    if (seen.has(key)) throw new Error(`Duplicate Dublin Literary Award row: ${record.year} ${record.title}`);
    seen.add(key);
  }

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

function plain(input: string) {
  return cleanText(wikiToPlainText(input));
}

/** Splits a cell naming one or more people ("A &<br>B", "A and B") into names. */
function people(raw: string) {
  return raw
    .split(/<br\s*\/?>/i)
    .flatMap((part) => normalizeAuthorList(plain(part).replace(/\s*&\s*$/, "")))
    .filter((name) => !isEmptyCell(name));
}

function isEmptyCell(input: string) {
  return !input || /^(?:n\/a|—|–|-)$/i.test(input);
}

function parseStatus(input: string): DublinStatus | undefined {
  if (/^winner\b/i.test(input)) return "winner";
  if (/^shortlist/i.test(input)) return "shortlist";
  return undefined;
}

function statusRank(status: RawAwardRecord["status"]) {
  if (status === "winner" || status === "co_winner") return 1;
  if (status === "shortlist") return 2;
  return 9;
}

/** The English title comes first; translated works add the original title after a line break. */
function splitTitleCell(raw: string) {
  const [first, ...rest] = raw.split(/<br\s*\/?>/i);
  const title = plain(first ?? "").replace(/^["“](.+)["”]$/, "$1");
  const originalTitle = rest.length ? plain(rest.join(" ")) : "";
  return { title, originalTitle: originalTitle || undefined };
}

function resolveLanguage(
  languageText: string,
  context: { year: number; title: string; hasTranslator: boolean; originalTitle?: string },
) {
  if (isEmptyCell(languageText)) {
    // Rows without Translator/Language cells: only treat as English when nothing
    // on the row suggests a translation.
    if (context.hasTranslator || context.originalTitle) {
      throw new Error(`Dublin Literary Award ${context.year} "${context.title}" looks translated but has no language.`);
    }
    return "en";
  }
  // Some rows name two languages ("English and Spanish"); keep the first.
  const firstName = languageText.split(/\s*(?:,|\/|\band\b)\s*/i)[0] ?? languageText;
  const code = languageCodeFromName(firstName);
  if (!code) {
    throw new Error(
      `Unmapped language "${languageText}" for ${context.year} "${context.title}". Add it to lib/book-language.ts.`,
    );
  }
  return code;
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

  const records = parseDublinLiteraryAwardRecords(prize, category, wikitext);
  if (!records.length) throw new Error(`Parser for ${PRIZE_ID} returned 0 records.`);
  const years = records.map((record) => record.year);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/dublin-literary-award.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    records: records.length,
    winners: records.filter((r) => r.status === "winner" || r.status === "co_winner").length,
    shortlisted: records.filter((r) => r.status === "shortlist").length,
    translated: records.filter((r) => r.originalLanguage).length,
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
