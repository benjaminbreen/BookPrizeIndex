import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import { cleanText, fetchMediaWikiWikitext, readPrizeRegistry, slugify, stripCellAttributes, writeRawAwardRecords } from "./helpers";
import { findCategorySection, parseAwardYear, parseCategoryRecords, resolveAuthorCell, resolveTitleCell } from "./national-jewish-book-awards";

const PRIZE_ID = "national-jewish-book-awards";
const OUTPUT_FILE = "national-jewish-book-awards-fiction.json";
const SOURCE_PAGE = "List of winners of the National Jewish Book Award";

/** Original language of each category whose name states it; other fiction categories are left unset. */
const CATEGORY_LANGUAGES: Record<string, string> = {
  "njba-hebrew-fiction-in-translation": "he",
};

export function fictionCategories(prize: PrizeRegistryEntry) {
  return prize.categories.filter((category) => category.bookType === "fiction");
}

/**
 * Reuses the nonfiction section parser (Year | Title | Author | Ref, winners only)
 * and adds the fiction bookType plus, for Hebrew Fiction in Translation, the
 * source's Translator column and the original language.
 */
export function parseNjbaFictionRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const translatorsByRow = parseTranslatorColumn(category, wikitext);
  const language = CATEGORY_LANGUAGES[category.id];
  return parseCategoryRecords(prize, category, wikitext).map((record) => {
    const notes = record.notes ? [record.notes] : [];
    const listedTranslators = translatorsByRow.get(`${record.year}:${slugify(record.title)}`) ?? [];
    // The source occasionally repeats the author in the Translator column; that is not a translator credit.
    const translators = listedTranslators.filter((name) => !record.authors.includes(name));
    if (listedTranslators.length > translators.length) {
      notes.push("The source's Translator column repeats the author's name, so no translator is recorded.");
    }
    return {
      ...record,
      bookType: category.bookType ?? "fiction",
      ...(translators.length ? { translators } : {}),
      ...(language ? { originalLanguage: language, englishEdition: { status: "confirmed" as const, title: record.title } } : {}),
      notes: notes.length ? notes.join(" ") : undefined,
    };
  });
}

function parseTranslatorColumn(category: PrizeCategoryRegistryEntry, wikitext: string) {
  const result = new Map<string, string[]>();
  const section = findCategorySection(category, wikitext);
  if (!section) return result;
  const start = section.body.search(/\{\|\s*class="[^"]*wikitable/);
  if (start < 0) return result;
  const end = section.body.indexOf("\n|}", start);
  const table = section.body.slice(start, end < 0 ? undefined : end);
  const headers = table
    .split("\n")
    .filter((line) => /^!/.test(line.trim()))
    .map((line) => cleanText(stripCellAttributes(line.trim().replace(/^!\s*/, ""))).toLowerCase());
  const translatorIndex = headers.findIndex((header) => /^translators?$/.test(header));
  const titleIndex = headers.findIndex((header) => header === "title");
  const yearIndex = headers.findIndex((header) => /^(?:year|date)$/.test(header));
  if (translatorIndex < 0 || titleIndex < 0 || yearIndex < 0) return result;

  for (const rawRow of table.split(/\n\|-/).slice(1)) {
    const cells = rawRow
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("|") && !/^\|[}+]/.test(line))
      .map((line) => stripCellAttributes(line.replace(/^\|\s*/, "")));
    const year = parseAwardYear(cells[yearIndex] ?? "");
    const title = resolveTitleCell(cells[titleIndex] ?? "");
    if (!year || !title) continue;
    result.set(`${year.year}:${slugify(title)}`, resolveAuthorCell(cells[translatorIndex] ?? "").authors);
  }
  return result;
}

async function main() {
  const registry = await readPrizeRegistry();
  const prize = registry.find((entry) => entry.id === PRIZE_ID);
  if (!prize) throw new Error(`Missing ${PRIZE_ID} in sources/prizes.json`);
  const categories = fictionCategories(prize);
  if (!categories.length) throw new Error(`No fiction categories registered for ${PRIZE_ID}`);

  const fileArgIndex = process.argv.indexOf("--wikitext");
  const wikitext = fileArgIndex >= 0 && process.argv[fileArgIndex + 1]
    ? await fs.readFile(process.argv[fileArgIndex + 1], "utf8")
    : await fetchMediaWikiWikitext(SOURCE_PAGE);

  const records: RawAwardRecord[] = [];
  const reports = [];
  for (const category of categories) {
    const categoryRecords = parseNjbaFictionRecords(prize, category, wikitext);
    if (!categoryRecords.length) throw new Error(`No rows parsed for category ${category.id} (${category.name}).`);
    records.push(...categoryRecords);
    const years = categoryRecords.map((record) => record.year);
    reports.push({
      categoryId: category.id,
      categoryName: category.name,
      sourceUrl: category.sourceUrl,
      records: categoryRecords.length,
      yearRange: `${Math.min(...years)}-${Math.max(...years)}`,
    });
  }
  records.sort((a, b) => a.categoryName.localeCompare(b.categoryName) || a.year - b.year || a.title.localeCompare(b.title));

  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/national-jewish-book-awards-fiction.ts",
    source: `Wikipedia: ${SOURCE_PAGE}`,
    sourceUrl: `https://en.wikipedia.org/wiki/${SOURCE_PAGE.replace(/ /g, "_")}`,
    notes: "Winners only, parsed from the fiction category section tables on the Wikipedia list page, which lists no finalists. Combined award years such as '2002-2003' are normalized to the later year and flagged in record notes.",
    categories: reports,
  });
  console.log(`Imported ${records.length} National Jewish Book Award fiction records.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
