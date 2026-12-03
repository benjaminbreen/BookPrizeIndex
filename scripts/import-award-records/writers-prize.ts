import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { PrizeRegistryEntry, RawAwardRecord, RawAwardRecordStatus } from "../../lib/award-records";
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
import {
  type BookForm,
  type BookFormLookup,
  type WikiArticle,
  fetchBookForms,
  fetchWikiArticles,
  findTitleFormInAuthorArticle,
  wikiLinkTarget,
} from "./wiki-book-form";
import { extractWikitables, parseWikitableRows, stripWikiNotes } from "./wikitable";

const PRIZE_ID = "writers-prize";
const OUTPUT_FILE = "writers-prize.json";
const SOURCE_PAGE = "The Writers' Prize";

export const WRITERS_PRIZE_CATEGORY_IDS = {
  overall: "writers-prize-overall",
  fiction: "writers-prize-fiction",
  nonfiction: "writers-prize-nonfiction",
} as const;

/**
 * The page says the Folio Prize was for "an English-language book of fiction"
 * in its first two years (2014-2015) and opened to all forms from 2017.
 */
const FICTION_ONLY_LAST_YEAR = 2015;

type CategoryKey = keyof typeof WRITERS_PRIZE_CATEGORY_IDS;
type Placement = { category: CategoryKey; status: RawAwardRecordStatus; form?: BookForm };

export type WritersPrizeRow = {
  year: number;
  title: string;
  authors: string[];
  placements: Placement[];
  /** Form the source table itself gives: the Folio fiction-only years, a genre category, or the title link's disambiguator. */
  rowForm?: BookForm;
  /** False for Folio-era and genre-category rows, whose form is settled by the table. */
  lookup: boolean;
  titleTarget: string;
  authorTarget?: string;
};

export type WritersPrizeSkip = {
  year: number;
  title: string;
  reason: "poetry" | "drama" | "form_unclear" | "conflict";
};

export type FormEvidence = {
  /** fetchBookForms results keyed by title target. */
  titleForms: Map<string, BookFormLookup>;
  /** fetchWikiArticles results keyed by author target, for the author-article fallback. */
  authorArticles: Map<string, WikiArticle>;
};

/**
 * Parses the "Recipients" table: Year (rowspanned header), Author, Title,
 * Result, Ref. Result cells are rowspanned over a year's shortlist, so the
 * last seen result carries down. From 2023 the result names a genre category
 * ("Fiction shortlist", "Overall winner<br />Non-fiction winner").
 */
export function parseWritersPrizeRows(wikitext: string): WritersPrizeRow[] {
  const start = wikitext.search(/==\s*Recipients\s*==/i);
  if (start === -1) throw new Error("Could not find The Writers' Prize recipients section.");
  const rest = wikitext.slice(start);
  const end = rest.slice(2).search(/\n==\s*[^=]/);
  const section = stripWikiNotes(end === -1 ? rest : rest.slice(0, end + 2));

  const rows: WritersPrizeRow[] = [];
  for (const table of extractWikitables(section)) {
    let year: number | undefined;
    let result = "";
    for (const row of parseWikitableRows(table)) {
      const cells = [...row.cells];
      if (!cells.length) continue;
      if (cells[0].header) {
        const match = plain(cells[0].text).match(/^(\d{4})\b/);
        if (!match) continue;
        year = Number(match[1]);
        result = "";
        cells.shift();
        // "No prize awarded" years carry only header cells.
        if (cells.every((cell) => cell.header)) continue;
      }
      if (!year || cells.length < 2) continue;
      if (cells[2] && plain(cells[2].text)) result = plain(cells[2].text);
      if (!result) throw new Error(`The Writers' Prize ${year}: row without a result.`);

      const authors = normalizeAuthorList(plain(cells[0].text));
      const title = plain(cells[1].text);
      if (!authors.length || !isLikelyTitle(title)) continue;

      const placements = parseResult(result, year);
      const categoryForm = placements.find((placement) => placement.form)?.form;
      const folio = year <= FICTION_ONLY_LAST_YEAR;
      rows.push({
        year,
        title,
        authors,
        placements,
        rowForm: categoryForm ?? (folio ? "fiction" : formFromTitleLink(cells[1].text)),
        lookup: !categoryForm && !folio,
        titleTarget: wikiLinkTarget(cells[1].text) ?? title,
        authorTarget: wikiLinkTarget(cells[0].text),
      });
    }
  }
  return rows;
}

/**
 * Settles each row's form and builds the records. Order of evidence: the row
 * itself (Folio years, genre category, title-link disambiguator); then the
 * title's own article (which must name the author); then the author's article,
 * when the title article gives no form. A row whose own form and article form
 * disagree is left out. Poetry, drama and unclear rows are left out.
 */
export function buildWritersPrizeRecords(
  prize: PrizeRegistryEntry,
  rows: WritersPrizeRow[],
  evidence: FormEvidence,
): { records: RawAwardRecord[]; skipped: WritersPrizeSkip[] } {
  const categories = new Map(prize.categories.map((category) => [category.id, category]));
  const categoryFor = (key: CategoryKey) => {
    const category = categories.get(WRITERS_PRIZE_CATEGORY_IDS[key]);
    if (!category) throw new Error(`Missing ${WRITERS_PRIZE_CATEGORY_IDS[key]} category in sources/prizes.json`);
    return category;
  };

  const records: RawAwardRecord[] = [];
  const skipped: WritersPrizeSkip[] = [];
  for (const row of rows) {
    const article = row.lookup ? articleForm(row, evidence) : undefined;
    if (row.rowForm && article && article.form !== row.rowForm) {
      skipped.push({ year: row.year, title: row.title, reason: "conflict" });
      continue;
    }
    const form = row.rowForm ?? article?.form;
    if (form === "poetry" || form === "drama") {
      skipped.push({ year: row.year, title: row.title, reason: form });
      continue;
    }
    if (!form) {
      skipped.push({ year: row.year, title: row.title, reason: "form_unclear" });
      continue;
    }
    const notes = !row.rowForm && article ? `Form from: ${article.url}` : undefined;
    for (const placement of row.placements) {
      const category = categoryFor(placement.category);
      records.push({
        awardId: prize.id,
        awardName: prize.name,
        categoryId: category.id,
        categoryName: category.name,
        bookType: form,
        year: row.year,
        status: placement.status,
        title: row.title,
        authors: row.authors,
        sourceUrl: category.sourceUrl,
        sourceLabel: category.sourceLabel,
        sourceConfidence: category.sourceConfidence,
        ...(notes ? { notes } : {}),
      });
    }
  }

  const seen = new Set<string>();
  for (const record of records) {
    const key = `${record.categoryId}:${record.year}:${slugify(record.title)}`;
    if (seen.has(key)) throw new Error(`Duplicate Writers' Prize row: ${record.categoryId} ${record.year} ${record.title}`);
    seen.add(key);
  }
  records.sort(
    (a, b) => b.year - a.year
      || a.categoryId.localeCompare(b.categoryId)
      || (a.status === "winner" ? 0 : 1) - (b.status === "winner" ? 0 : 1)
      || a.title.localeCompare(b.title),
  );
  return { records, skipped };
}

function articleForm(row: WritersPrizeRow, evidence: FormEvidence): { form: BookForm; url: string } | undefined {
  const fromTitle = evidence.titleForms.get(row.titleTarget);
  if (fromTitle?.form && fromTitle.url) return { form: fromTitle.form, url: fromTitle.url };
  const author = row.authorTarget ? evidence.authorArticles.get(row.authorTarget) : undefined;
  if (!author || author.missing || author.redirectedAway || !author.wikitext) return undefined;
  const found = findTitleFormInAuthorArticle(author.wikitext, row.title);
  return found ? { form: found.form, url: author.url } : undefined;
}

/** The title and author articles to fetch for rows whose form is not settled by the table. */
export async function fetchWritersPrizeEvidence(rows: WritersPrizeRow[]): Promise<FormEvidence> {
  const lookupRows = rows.filter((row) => row.lookup);
  const titleForms = await fetchBookForms(lookupRows.map((row) => ({ target: row.titleTarget, author: row.authors[0] })));
  const authorTargets = lookupRows
    .filter((row) => !titleForms.get(row.titleTarget)?.form && row.authorTarget)
    .map((row) => row.authorTarget!);
  const authorArticles = await fetchWikiArticles(authorTargets);
  return { titleForms, authorArticles };
}

function parseResult(result: string, year: number): Placement[] {
  return result.split(/(?<=winner|shortlist)\s+/i).map((part): Placement => {
    const match = part.trim().match(/^(overall|fiction|non-?fiction|poetry)?\s*(winner|shortlist)$/i);
    if (!match) throw new Error(`The Writers' Prize ${year}: unrecognised result ${JSON.stringify(part)}.`);
    const status: RawAwardRecordStatus = match[2].toLowerCase() === "winner" ? "winner" : "shortlist";
    const label = (match[1] ?? "").toLowerCase().replace("-", "");
    if (label === "fiction") return { category: "fiction", status, form: "fiction" };
    if (label === "nonfiction") return { category: "nonfiction", status, form: "nonfiction" };
    // There is no poetry category to emit; the placement only marks the row as poetry.
    if (label === "poetry") return { category: "overall", status, form: "poetry" };
    return { category: "overall", status };
  });
}

/** Reads the form from the disambiguator of the title's wiki link, e.g. [[Golden Hill (novel)|Golden Hill]]. */
export function formFromTitleLink(titleCell: string): BookForm | undefined {
  const target = titleCell.match(/\[\[([^\]|]+)/)?.[1] ?? "";
  const disambiguator = target.match(/\(([^()]+)\)\s*$/)?.[1]?.toLowerCase() ?? "";
  if (/\bnovel\b|\bnovella\b|\bshort story collection\b/.test(disambiguator)) return "fiction";
  if (/\bmemoir\b/.test(disambiguator)) return "nonfiction";
  return undefined;
}

function plain(input: string) {
  return cleanText(wikiToPlainText(input.replace(/^\|+/, "")).replace(/\|\s*$/, ""));
}

async function main() {
  const registry = await readPrizeRegistry();
  const prize = registry.find((entry) => entry.id === PRIZE_ID);
  if (!prize) throw new Error(`Missing ${PRIZE_ID} entry in sources/prizes.json`);
  const overall = prize.categories.find((entry) => entry.id === WRITERS_PRIZE_CATEGORY_IDS.overall);
  if (!overall) throw new Error(`Missing ${WRITERS_PRIZE_CATEGORY_IDS.overall} category in sources/prizes.json`);

  const fileArgIndex = process.argv.indexOf("--wikitext");
  const wikitext = fileArgIndex >= 0 && process.argv[fileArgIndex + 1]
    ? await fs.readFile(process.argv[fileArgIndex + 1], "utf8")
    : await fetchMediaWikiWikitext(SOURCE_PAGE);

  const rows = parseWritersPrizeRows(wikitext);
  const { records, skipped } = buildWritersPrizeRecords(prize, rows, await fetchWritersPrizeEvidence(rows));
  if (!records.length) throw new Error(`Parser for ${PRIZE_ID} returned 0 records.`);
  const years = records.map((record) => record.year);
  const skippedFor = (reason: WritersPrizeSkip["reason"]) => skipped.filter((s) => s.reason === reason).length;
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/writers-prize.ts",
    source: overall.sourceLabel,
    sourceUrl: overall.sourceUrl,
    records: records.length,
    winners: records.filter((r) => r.status === "winner").length,
    shortlisted: records.filter((r) => r.status === "shortlist").length,
    fiction: records.filter((r) => r.bookType === "fiction").length,
    nonfiction: records.filter((r) => r.bookType === "nonfiction").length,
    formFromArticle: records.filter((r) => r.notes?.startsWith("Form from:")).length,
    skippedPoetry: skippedFor("poetry"),
    skippedDrama: skippedFor("drama"),
    skippedFormUnclear: skippedFor("form_unclear"),
    skippedConflict: skippedFor("conflict"),
    yearRange: `${Math.min(...years)}-${Math.max(...years)}`,
  });
  console.log(`Imported ${records.length} ${prize.name} records into ${OUTPUT_FILE}.`);
  console.log(`Left out ${skipped.length} rows: ${skipped.map((s) => `${s.year} ${s.title} (${s.reason})`).join("; ")}`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
