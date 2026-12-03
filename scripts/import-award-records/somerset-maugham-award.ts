import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { BookType } from "../../lib/book-type";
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

const PRIZE_ID = "somerset-maugham-award";
const CATEGORY_ID = "somerset-maugham-award";
const OUTPUT_FILE = "somerset-maugham-award.json";
const SOURCE_PAGE = "Somerset_Maugham_Award";

export type MaughamForm = BookForm | "unclear";

export type MaughamRow = {
  year: number;
  title: string;
  /** Extra source text taken off the title, such as a US title. */
  titleNote?: string;
  authors: string[];
  publisher: string;
  rawTitle: string;
  /** The Wikipedia article the title cell links to, if any. */
  titleTarget?: string;
  /** The Wikipedia article the author cell links to, if any. */
  authorTarget?: string;
};

export type MaughamLookups = {
  /** Form lookups for title link targets, from `fetchBookForms`. */
  titleForms?: Map<string, BookFormLookup>;
  /** Author articles, from `fetchWikiArticles`, used only when the title has no article of its own. */
  authorArticles?: Map<string, WikiArticle>;
};

type RowSummary = { year: number; title: string; author: string };

export type MaughamParseResult = {
  records: RawAwardRecord[];
  /** Every winning book the table lists, before the form filter. */
  winnerRows: number;
  /** Rows left out because the source names an author but no book. */
  authorOnlyRows: Array<{ year: number; author: string }>;
  /** Years the source marks as having no award. */
  noAwardYears: number[];
  poetryRows: RowSummary[];
  dramaRows: RowSummary[];
  /** Rows left out because no source makes the form plain, or sources disagree. */
  unclearFormRows: Array<RowSummary & { conflict?: string }>;
  /** How the form of each emitted record was established. */
  formEvidence: { row: number; titleArticle: number; authorArticle: number };
};

/**
 * Decides a winner's form only from what the source row itself says: a link to
 * a Wikipedia article disambiguated as a novel or story collection, a title
 * that names its form ("& Other Stories", "Five Short Novels", "Preliminary
 * Essays", "The Biography", "Bad Diaspora Poems"), or a poetry imprint in the
 * publisher cell.
 */
export function classifyMaughamForm(rawTitleCell: string, title: string, publisher: string): { form: MaughamForm; evidence?: string } {
  const signals: Array<{ form: MaughamForm; evidence: string }> = [];
  const linkTarget = rawTitleCell.match(/\((?:[^()|\]]*\s)?(novel|novella|short story collection)\)/i);
  if (linkTarget) signals.push({ form: "fiction", evidence: `the source links the title to an article disambiguated as "(${linkTarget[0].slice(1, -1)})"` });
  if (/\bstories\b|\bshort novels?\b|:\s*a novel\b/i.test(title)) signals.push({ form: "fiction", evidence: "the title in the source names the form" });
  if (/\b(?:biography|essays|memoir)\b/i.test(title)) signals.push({ form: "nonfiction", evidence: "the title in the source names the form" });
  if (/\b(?:poems|elegies)\b/i.test(title)) signals.push({ form: "poetry", evidence: "the title in the source names the form" });
  if (/\bpoetry\b/i.test(publisher)) signals.push({ form: "poetry", evidence: "the publisher cell in the source names a poetry list" });
  const forms = new Set(signals.map((signal) => signal.form));
  if (forms.size !== 1) return { form: "unclear" };
  return signals[0];
}

/**
 * Reads the decade tables under "List of winners": Year (row header, often
 * rowspanned), Author, Title, Publisher, then an optional Prize (money) column
 * in the 2010s table and a Ref. column. Every listed book is a winner; there is
 * no shortlist.
 */
export function extractMaughamRows(wikitext: string) {
  const start = wikitext.search(/==\s*List of winners\s*==/i);
  if (start === -1) throw new Error("Could not find the Somerset Maugham Award list of winners section.");
  const rest = wikitext.slice(start);
  const end = rest.slice(2).search(/\n==\s*[^=]/);
  const section = stripWikiNotes(end === -1 ? rest : rest.slice(0, end + 2));

  const rows: MaughamRow[] = [];
  const noAwardYears: number[] = [];
  const authorOnlyRows: Array<{ year: number; author: string }> = [];
  for (const table of extractWikitables(section)) {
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
      if (!year || !cells.length) continue;
      if (/^no award/i.test(plain(cells[0].text))) {
        noAwardYears.push(year);
        continue;
      }
      const authors = normalizeAuthorList(plain(cells[0].text));
      const rawTitle = cells[1]?.text ?? "";
      const { title, note } = cleanTitle(rawTitle);
      if (!authors.length) throw new Error(`Somerset Maugham Award ${year}: row without an author.`);
      if (!isLikelyTitle(title)) {
        authorOnlyRows.push({ year, author: authors.join("; ") });
        continue;
      }
      const titleTarget = wikiLinkTarget(rawTitle);
      const authorTarget = wikiLinkTarget(cells[0].text);
      rows.push({
        year,
        title,
        ...(note ? { titleNote: note } : {}),
        authors,
        publisher: cells[2] ? plain(cells[2].text) : "",
        rawTitle,
        ...(titleTarget ? { titleTarget } : {}),
        ...(authorTarget ? { authorTarget } : {}),
      });
    }
  }
  return { rows, noAwardYears, authorOnlyRows };
}

/**
 * Builds records for the winners whose form is established, in this order:
 * 1. the source row itself (see `classifyMaughamForm`);
 * 2. the Wikipedia article the title links to (infobox genre and lead sentence);
 * 3. only when the title has no article of its own, the author's article, if it
 *    names this exact title with its form beside it.
 * If the row and the title article disagree, the row is left out. Poetry and
 * drama rows are left out and counted.
 */
export function parseSomersetMaughamAward(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
  lookups: MaughamLookups = {},
): MaughamParseResult {
  const { rows, noAwardYears, authorOnlyRows } = extractMaughamRows(wikitext);
  const result: MaughamParseResult = {
    records: [],
    winnerRows: rows.length,
    authorOnlyRows,
    noAwardYears,
    poetryRows: [],
    dramaRows: [],
    unclearFormRows: [],
    formEvidence: { row: 0, titleArticle: 0, authorArticle: 0 },
  };

  for (const row of rows) {
    const summary = { year: row.year, title: row.title, author: row.authors.join("; ") };
    const rowSignal = classifyMaughamForm(row.rawTitle, row.title, row.publisher);
    const titleLookup = row.titleTarget ? lookups.titleForms?.get(row.titleTarget) : undefined;
    const articleForm = titleLookup?.usable ? titleLookup.form : undefined;

    let form: BookForm | undefined;
    let evidence: "row" | "titleArticle" | "authorArticle" | undefined;
    const notes: string[] = [];
    if (rowSignal.form !== "unclear" && articleForm && articleForm !== rowSignal.form) {
      result.unclearFormRows.push({ ...summary, conflict: `row says ${rowSignal.form}, ${titleLookup?.url} says ${articleForm}` });
      continue;
    }
    if (rowSignal.form !== "unclear") {
      form = rowSignal.form;
      evidence = "row";
      notes.push(`Form set to ${form} because ${rowSignal.evidence}.`);
      if (articleForm) notes.push(`Form from: ${titleLookup?.url}`);
    } else if (articleForm) {
      form = articleForm;
      evidence = "titleArticle";
      notes.push(`Form from: ${titleLookup?.url}`);
    } else if (!titleLookup?.usable && row.authorTarget) {
      const authorArticle = lookups.authorArticles?.get(row.authorTarget);
      const authorForm = authorArticle?.wikitext && !authorArticle.missing
        ? findTitleFormInAuthorArticle(authorArticle.wikitext, row.title)
        : undefined;
      if (authorForm && authorArticle) {
        form = authorForm.form;
        evidence = "authorArticle";
        notes.push(`Form from: ${authorArticle.url} (the author's article calls it "${authorForm.phrase}").`);
      }
    }

    if (!form || !evidence) {
      result.unclearFormRows.push(summary);
      continue;
    }
    if (form === "poetry") {
      result.poetryRows.push(summary);
      continue;
    }
    if (form === "drama") {
      result.dramaRows.push(summary);
      continue;
    }
    result.formEvidence[evidence] += 1;
    const bookType: BookType = form;
    result.records.push({
      awardId: prize.id,
      awardName: prize.name,
      categoryId: category.id,
      categoryName: category.name,
      bookType,
      year: row.year,
      status: "winner",
      title: row.title,
      authors: row.authors,
      ...(row.publisher ? { publisher: row.publisher } : {}),
      sourceUrl: category.sourceUrl,
      sourceLabel: category.sourceLabel,
      sourceConfidence: category.sourceConfidence,
      notes: [...notes, row.titleNote].filter(Boolean).join(" "),
    });
  }

  const seen = new Set<string>();
  for (const record of result.records) {
    const key = `${record.year}:${slugify(record.title)}`;
    if (seen.has(key)) throw new Error(`Duplicate Somerset Maugham Award row: ${record.year} ${record.title}`);
    seen.add(key);
  }
  result.records.sort((a, b) => b.year - a.year || a.title.localeCompare(b.title));
  return result;
}

function cleanTitle(rawTitleCell: string) {
  let title = plain(rawTitleCell);
  let note: string | undefined;
  const alternate = title.match(/\s*\((US title:[^)]*)\)\s*$/i);
  if (alternate) {
    note = `Source also gives "${cleanText(alternate[1])}".`;
    title = title.slice(0, alternate.index).trim();
  }
  return { title: title.replace(/^["“](.+)["”]$/, "$1"), note };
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
  const refresh = process.argv.includes("--refresh-wiki-cache");

  const { rows } = extractMaughamRows(wikitext);
  const titleForms = await fetchBookForms(
    rows.filter((row) => row.titleTarget).map((row) => ({ target: row.titleTarget!, author: row.authors[0] })),
    { refresh },
  );
  const authorTargets = rows
    .filter((row) => row.authorTarget && !(row.titleTarget && titleForms.get(row.titleTarget)?.usable))
    .map((row) => row.authorTarget!);
  const authorArticles = await fetchWikiArticles(authorTargets, { refresh });

  const parsed = parseSomersetMaughamAward(prize, category, wikitext, { titleForms, authorArticles });
  const { records } = parsed;
  if (!records.length) throw new Error(`Parser for ${PRIZE_ID} returned 0 records.`);
  const years = records.map((record) => record.year);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/somerset-maugham-award.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    formSources: "Source row, then the linked Wikipedia article for the title, then the author's article (see notes on each record).",
    records: records.length,
    winners: records.length,
    fiction: records.filter((r) => r.bookType === "fiction").length,
    nonfiction: records.filter((r) => r.bookType === "nonfiction").length,
    formEvidence: parsed.formEvidence,
    sourceWinnerRows: parsed.winnerRows,
    omittedPoetry: parsed.poetryRows.length,
    omittedDrama: parsed.dramaRows.length,
    omittedUnclearForm: parsed.unclearFormRows.length,
    omittedConflictingForm: parsed.unclearFormRows.filter((row) => row.conflict).length,
    omittedAuthorOnly: parsed.authorOnlyRows.length,
    noAwardYears: parsed.noAwardYears,
    yearRange: `${Math.min(...years)}-${Math.max(...years)}`,
  });
  console.log(
    `Imported ${records.length} ${prize.name} records into ${OUTPUT_FILE} ` +
      `(${records.filter((r) => r.bookType === "fiction").length} fiction, ` +
      `${records.filter((r) => r.bookType === "nonfiction").length} nonfiction; ` +
      `form from row ${parsed.formEvidence.row}, title article ${parsed.formEvidence.titleArticle}, ` +
      `author article ${parsed.formEvidence.authorArticle}). ` +
      `${parsed.winnerRows} winner rows in source; left out ${parsed.poetryRows.length} poetry, ` +
      `${parsed.dramaRows.length} drama, ${parsed.unclearFormRows.length} unclear form ` +
      `(${parsed.unclearFormRows.filter((row) => row.conflict).length} with conflicting sources), ` +
      `${parsed.authorOnlyRows.length} author-only; no award ${parsed.noAwardYears.join(", ")}.`,
  );
  for (const row of parsed.unclearFormRows.filter((r) => r.conflict)) {
    console.log(`  Conflict: ${row.year} ${row.title}: ${row.conflict}`);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
