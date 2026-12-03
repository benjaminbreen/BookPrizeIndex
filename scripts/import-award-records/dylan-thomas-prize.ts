import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type {
  PrizeCategoryRegistryEntry,
  PrizeRegistryEntry,
  RawAwardRecord,
  RawAwardRecordStatus,
} from "../../lib/award-records";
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

const PRIZE_ID = "dylan-thomas-prize";
const CATEGORY_ID = "dylan-thomas-prize";
const OUTPUT_FILE = "dylan-thomas-prize.json";
const SOURCE_PAGE = "Dylan_Thomas_Prize";

export type DylanThomasRow = {
  year: number;
  status: RawAwardRecordStatus;
  title: string;
  authors: string[];
  publisher?: string;
  /** Form the row itself names: a title-link disambiguator or a title ending in "Stories". */
  rowForm?: BookForm;
  titleTarget: string;
  authorTarget?: string;
};

export type DylanThomasSkip = {
  year: number;
  title: string;
  reason: "longlist" | "two_titles" | "poetry" | "drama" | "form_unclear" | "conflict";
};

export type FormEvidence = {
  /** fetchBookForms results keyed by title target. */
  titleForms: Map<string, BookFormLookup>;
  /** fetchWikiArticles results keyed by author target, for the author-article fallback. */
  authorArticles: Map<string, WikiArticle>;
};

/**
 * Parses the "Recipients" table: Year (rowspanned header), Author, Title,
 * Publisher, Result, Ref. Result cells are rowspanned over each status group,
 * so the last seen result carries down. The table has no form column.
 * Longlists appear for only five years (2017, 2019-2022), so they are left
 * out, as is a row that lists two books.
 */
export function parseDylanThomasPrizeRows(wikitext: string): { rows: DylanThomasRow[]; skipped: DylanThomasSkip[] } {
  const start = wikitext.search(/==\s*Recipients\s*==/i);
  if (start === -1) throw new Error("Could not find the Dylan Thomas Prize recipients section.");
  const rest = wikitext.slice(start);
  const end = rest.slice(2).search(/\n==\s*[^=]/);
  const section = stripWikiNotes(end === -1 ? rest : rest.slice(0, end + 2));

  const rows: DylanThomasRow[] = [];
  const skipped: DylanThomasSkip[] = [];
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
      }
      if (!year || cells.length < 2) continue;
      if (cells[3] && plain(cells[3].text)) result = plain(cells[3].text);
      const status = parseStatus(result, year);

      const authors = normalizeAuthorList(authorText(cells[0].text));
      const titleCell = cells[1].text;
      const title = plain(titleCell);
      const publisher = cells[2] ? plain(cells[2].text).replace(/^[—–-]$/, "") : "";
      if (!authors.length || !isLikelyTitle(title)) continue;

      if (status === "longlist") {
        skipped.push({ year, title, reason: "longlist" });
        continue;
      }
      if ((titleCell.match(/''/g) ?? []).length > 2) {
        skipped.push({ year, title, reason: "two_titles" });
        continue;
      }
      rows.push({
        year,
        status,
        title,
        authors,
        ...(publisher ? { publisher } : {}),
        rowForm: formFromRow(titleCell, title),
        titleTarget: wikiLinkTarget(titleCell) ?? title,
        authorTarget: wikiLinkTarget(cells[0].text),
      });
    }
  }
  return { rows, skipped };
}

/**
 * Settles each row's form and builds the records. Order of evidence: the row
 * itself; then the title's own article (which must name the author); then the
 * author's article, when the title article gives no form. A row whose own form
 * and article form disagree is left out. Poetry, drama and unclear rows are
 * left out.
 */
export function buildDylanThomasPrizeRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  rows: DylanThomasRow[],
  evidence: FormEvidence,
): { records: RawAwardRecord[]; skipped: DylanThomasSkip[] } {
  const records: RawAwardRecord[] = [];
  const skipped: DylanThomasSkip[] = [];
  for (const row of rows) {
    const article = articleForm(row, evidence);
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
    records.push({
      awardId: prize.id,
      awardName: prize.name,
      categoryId: category.id,
      categoryName: category.name,
      bookType: form,
      year: row.year,
      status: row.status,
      title: row.title,
      authors: row.authors,
      ...(row.publisher ? { publisher: row.publisher } : {}),
      sourceUrl: category.sourceUrl,
      sourceLabel: category.sourceLabel,
      sourceConfidence: category.sourceConfidence,
      ...(notes ? { notes } : {}),
    });
  }

  const seen = new Set<string>();
  for (const record of records) {
    const key = `${record.year}:${slugify(record.title)}`;
    if (seen.has(key)) throw new Error(`Duplicate Dylan Thomas Prize row: ${record.year} ${record.title}`);
    seen.add(key);
  }
  records.sort(
    (a, b) => b.year - a.year || (a.status === "winner" ? 0 : 1) - (b.status === "winner" ? 0 : 1) || a.title.localeCompare(b.title),
  );
  return { records, skipped };
}

function articleForm(row: DylanThomasRow, evidence: FormEvidence): { form: BookForm; url: string } | undefined {
  const fromTitle = evidence.titleForms.get(row.titleTarget);
  if (fromTitle?.form && fromTitle.url) return { form: fromTitle.form, url: fromTitle.url };
  const author = row.authorTarget ? evidence.authorArticles.get(row.authorTarget) : undefined;
  if (!author || author.missing || author.redirectedAway || !author.wikitext) return undefined;
  const found = findTitleFormInAuthorArticle(author.wikitext, row.title);
  return found ? { form: found.form, url: author.url } : undefined;
}

/** Fetches the title articles, then the author articles for rows the title article does not settle. */
export async function fetchDylanThomasEvidence(rows: DylanThomasRow[]): Promise<FormEvidence> {
  const titleForms = await fetchBookForms(rows.map((row) => ({ target: row.titleTarget, author: row.authors[0] })));
  const authorTargets = rows
    .filter((row) => !titleForms.get(row.titleTarget)?.form && row.authorTarget)
    .map((row) => row.authorTarget!);
  const authorArticles = await fetchWikiArticles(authorTargets);
  return { titleForms, authorArticles };
}

function parseStatus(result: string, year: number): RawAwardRecordStatus | "longlist" {
  if (/^winner$/i.test(result)) return "winner";
  if (/^shortlist$/i.test(result)) return "shortlist";
  if (/^longlist$/i.test(result)) return "longlist";
  throw new Error(`Dylan Thomas Prize ${year}: unrecognised result ${JSON.stringify(result)}.`);
}

/**
 * The row's own evidence of fiction: the title's wiki link disambiguator
 * ("[[Luster (novel)|Luster]]") or a title ending in "Stories".
 */
export function formFromRow(titleCell: string, title: string): BookForm | undefined {
  const target = titleCell.match(/\[\[([^\]|]+)/)?.[1] ?? "";
  const disambiguator = target.match(/\(([^()]+)\)\s*$/)?.[1]?.toLowerCase() ?? "";
  if (/\bnovel\b|\bnovella\b|\bshort story collection\b/.test(disambiguator)) return "fiction";
  if (/(?::\s*|\band other\s+)stories$/i.test(title)) return "fiction";
  return undefined;
}

/**
 * The page writes authors with {{Sortname}}; one row fills positional
 * parameters after blank first=/last= ones, which the shared helper misses.
 */
function authorText(cell: string) {
  const withNames = cell.replace(/\{\{[Ss]ortname\|([^{}]+)\}\}/g, (_match, body: string) => {
    const named = new Map<string, string>();
    const positional: string[] = [];
    for (const part of body.split("|").map((value) => value.trim())) {
      const eq = part.indexOf("=");
      if (eq > 0) named.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
      else if (part) positional.push(part);
    }
    const first = named.get("first") || positional.shift() || "";
    const last = named.get("last") || positional.shift() || "";
    return `${first} ${last}`;
  });
  return plain(withNames);
}

function plain(input: string) {
  return cleanText(wikiToPlainText(input.replace(/^\|+/, "")).replace(/\|\s*$/, ""));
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

  const parsed = parseDylanThomasPrizeRows(wikitext);
  const built = buildDylanThomasPrizeRecords(prize, category, parsed.rows, await fetchDylanThomasEvidence(parsed.rows));
  const { records } = built;
  const skipped = [...parsed.skipped, ...built.skipped];
  if (!records.length) throw new Error(`Parser for ${PRIZE_ID} returned 0 records.`);
  const years = records.map((record) => record.year);
  const skippedFor = (reason: DylanThomasSkip["reason"]) => skipped.filter((s) => s.reason === reason).length;
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/dylan-thomas-prize.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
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
    skippedLonglist: skippedFor("longlist"),
    skippedTwoTitles: skippedFor("two_titles"),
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
