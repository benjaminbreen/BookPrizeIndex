import type { BookType } from "../../lib/book-type";
import type {
  PrizeCategoryRegistryEntry,
  PrizeRegistryEntry,
  RawAwardRecord,
  RawAwardRecordStatus,
} from "../../lib/award-records";
import fs from "node:fs/promises";
import path from "node:path";
import { fetchMediaWikiWikitext, isLikelyTitle, readPrizeRegistry, root, slugify, writeRawAwardRecords } from "./helpers";
import { type WikiGridCell, authorCellText, cleanTitleText } from "./wikitable-grid";
import {
  type BookForm,
  type BookFormLookup,
  type WikiArticle,
  fetchBookForms,
  fetchWikiArticles,
  findTitleFormInAuthorArticle,
  wikiLinkTarget,
} from "./wiki-book-form";

/**
 * Shared record building for Wikipedia-sourced prizes, used by the British prizes added in
 * December 2026 (Hawthornden, Femina–Vie Heureuse, John Llewellyn Rhys, W. H. Smith, Guardian
 * Fiction). Several of these went to fiction, nonfiction, poetry and drama alike without saying
 * which, so a row's form is settled the way the Somerset Maugham importer does it: from the row
 * itself, then the title's own Wikipedia article, then the author's article. A fourth check looks
 * for the same book (title and author surname) among this project's raw records from prize
 * categories restricted to fiction or to nonfiction, such as the Booker or the Duff Cooper. Rows
 * whose form no source makes plain are left out and counted rather than guessed.
 */

export type PrizeRow = {
  year: number;
  title: string;
  authors: string[];
  status: RawAwardRecordStatus;
  publisher?: string;
  /** The title cell as wiki markup, for link-target disambiguation such as "(novel)". */
  rawTitle: string;
  titleTarget?: string;
  authorTarget?: string;
  /** Source caveats carried onto the record. */
  note?: string;
};

export type RowForm = BookForm | "unclear";

type RowSummary = { year: number; title: string; author: string };

export type MixedFormResult = {
  records: RawAwardRecord[];
  sourceRows: number;
  poetryRows: RowSummary[];
  dramaRows: RowSummary[];
  unclearFormRows: Array<RowSummary & { conflict?: string }>;
  formEvidence: { row: number; titleArticle: number; authorArticle: number; otherPrize: number };
};

export type FormLookups = {
  titleForms?: Map<string, BookFormLookup>;
  authorArticles?: Map<string, WikiArticle>;
  /** From `loadSingleFormIndex`: book key -> single-form categories that list it. */
  singleFormIndex?: Map<string, SingleFormEvidence[]>;
};

export type SingleFormEvidence = { form: "fiction" | "nonfiction"; awardName: string; categoryName: string };

/** Key for matching a book across prizes: first title segment plus the author's surname. */
export function bookMatchKey(title: string, author: string) {
  const titleKey = slugify(title.replace(/^(?:the|a|an)\s+/i, "").split(/[:;]/)[0]);
  const surname = slugify(author).split("-").pop() ?? "";
  return `${titleKey}|${surname}`;
}

/**
 * Indexes raw award records whose category is restricted to fiction or to nonfiction (by its own
 * `bookType`, or the prize's, defaulting to nonfiction as the registry does). Prizes being imported
 * are excluded so a prize never settles its own rows.
 */
export async function loadSingleFormIndex(excludeAwardIds: string[]): Promise<Map<string, SingleFormEvidence[]>> {
  const registry = await readPrizeRegistry();
  const categoryForm = new Map<string, BookType>();
  for (const prize of registry) {
    for (const category of prize.categories) categoryForm.set(category.id, category.bookType ?? prize.bookType ?? "nonfiction");
  }
  const dir = path.join(root, "data", "raw", "award-records");
  const index = new Map<string, SingleFormEvidence[]>();
  for (const file of await fs.readdir(dir)) {
    if (!file.endsWith(".json") || file === "import-report.json") continue;
    const parsed = JSON.parse(await fs.readFile(path.join(dir, file), "utf8")) as { records?: RawAwardRecord[] };
    for (const record of parsed.records ?? []) {
      if (excludeAwardIds.includes(record.awardId)) continue;
      const form = categoryForm.get(record.categoryId);
      if (form !== "fiction" && form !== "nonfiction") continue;
      for (const author of record.authors) {
        const key = bookMatchKey(record.title, author);
        const list = index.get(key) ?? [];
        if (!list.some((item) => item.categoryName === record.categoryName && item.awardName === record.awardName)) {
          list.push({ form, awardName: record.awardName, categoryName: record.categoryName });
        }
        index.set(key, list);
      }
    }
  }
  return index;
}

/** Reads a form only from what the row says: a disambiguated link target or a title naming its form. */
export function classifyRowForm(rawTitleCell: string, title: string, publisher = ""): { form: RowForm; evidence?: string } {
  const signals: Array<{ form: BookForm; evidence: string }> = [];
  const target = rawTitleCell.match(/\((?:[^()|\]]*\s)?(novel|novella|short story collection|poem|poetry collection|play|book|memoir|travel book)\)/i);
  if (target) {
    const word = target[1].toLowerCase();
    const form: BookForm | undefined =
      word === "poem" || word === "poetry collection" ? "poetry"
        : word === "play" ? "drama"
          : word === "memoir" || word === "travel book" ? "nonfiction"
            : word === "book" ? undefined
              : "fiction";
    if (form) signals.push({ form, evidence: `the source links the title to an article disambiguated as "(${target[0].slice(1, -1)})"` });
  }
  if (/\bstories\b|\bshort novels?\b|:\s*a novel\b/i.test(title)) signals.push({ form: "fiction", evidence: "the title in the source names the form" });
  if (/\b(?:biography|essays|memoirs?|letters|journals?|diaries)\b/i.test(title)) signals.push({ form: "nonfiction", evidence: "the title in the source names the form" });
  if (/\b(?:poems|elegies|sonnets)\b/i.test(title)) signals.push({ form: "poetry", evidence: "the title in the source names the form" });
  if (/\bpoetry\b/i.test(publisher)) signals.push({ form: "poetry", evidence: "the publisher cell in the source names a poetry list" });
  const forms = new Set(signals.map((signal) => signal.form));
  if (forms.size !== 1) return { form: "unclear" };
  return signals[0];
}

/** Fetches (with the shared on-disk cache) the articles `buildMixedFormRecords` reads. */
export async function loadFormLookups(
  rows: PrizeRow[],
  options: { refresh?: boolean; excludeAwardIds?: string[] } = {},
): Promise<FormLookups> {
  const titleForms = await fetchBookForms(
    rows.filter((row) => row.titleTarget).map((row) => ({ target: row.titleTarget!, author: row.authors[0] })),
    options,
  );
  const authorTargets = rows
    .filter((row) => row.authorTarget && !(row.titleTarget && titleForms.get(row.titleTarget)?.usable))
    .map((row) => row.authorTarget!);
  const authorArticles = await fetchWikiArticles(authorTargets, options);
  const singleFormIndex = await loadSingleFormIndex(options.excludeAwardIds ?? []);
  return { titleForms, authorArticles, singleFormIndex };
}

export function buildMixedFormRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  rows: PrizeRow[],
  lookups: FormLookups = {},
): MixedFormResult {
  const result: MixedFormResult = {
    records: [],
    sourceRows: rows.length,
    poetryRows: [],
    dramaRows: [],
    unclearFormRows: [],
    formEvidence: { row: 0, titleArticle: 0, authorArticle: 0, otherPrize: 0 },
  };

  for (const row of rows) {
    const summary = { year: row.year, title: row.title, author: row.authors.join("; ") };
    const rowSignal = classifyRowForm(row.rawTitle, row.title, row.publisher);
    const titleLookup = row.titleTarget ? lookups.titleForms?.get(row.titleTarget) : undefined;
    const articleForm = titleLookup?.usable ? titleLookup.form : undefined;

    let form: BookForm | undefined;
    let evidence: keyof MixedFormResult["formEvidence"] | undefined;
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

    if (!form) {
      const matches = lookups.singleFormIndex?.get(bookMatchKey(row.title, row.authors[0])) ?? [];
      const forms = new Set(matches.map((match) => match.form));
      if (forms.size === 1) {
        form = matches[0].form;
        evidence = "otherPrize";
        notes.push(
          `Form set to ${form} because the book also appears in ${matches
            .map((match) => `${match.awardName} (${match.categoryName})`)
            .join("; ")}, restricted to ${form}.`,
        );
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
    result.records.push(toRecord(prize, category, row, form, [...notes, row.note].filter(Boolean).join(" ")));
  }

  finalize(result.records, prize.name);
  return result;
}

/** For prizes restricted to one form (the Guardian Fiction Prize). */
export function buildFixedFormRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  rows: PrizeRow[],
  bookType: BookType,
): RawAwardRecord[] {
  const records = rows.map((row) => toRecord(prize, category, row, bookType, row.note));
  finalize(records, prize.name);
  return records;
}

export function summarizeMixedForm(result: MixedFormResult) {
  return {
    records: result.records.length,
    winners: result.records.filter((record) => record.status === "winner").length,
    fiction: result.records.filter((record) => record.bookType === "fiction").length,
    nonfiction: result.records.filter((record) => record.bookType === "nonfiction").length,
    formEvidence: result.formEvidence,
    sourceRows: result.sourceRows,
    omittedPoetry: result.poetryRows.length,
    omittedDrama: result.dramaRows.length,
    omittedUnclearForm: result.unclearFormRows.length,
    omittedConflictingForm: result.unclearFormRows.filter((row) => row.conflict).length,
    yearRange: yearRange(result.records),
  };
}

export function yearRange(records: RawAwardRecord[]) {
  const years = records.map((record) => record.year);
  return years.length ? `${Math.min(...years)}-${Math.max(...years)}` : "none";
}

function toRecord(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  row: PrizeRow,
  bookType: BookType,
  notes: string | undefined,
): RawAwardRecord {
  return {
    awardId: prize.id,
    awardName: prize.name,
    categoryId: category.id,
    categoryName: category.name,
    bookType,
    year: row.year,
    status: row.status,
    title: row.title,
    authors: row.authors,
    ...(row.publisher ? { publisher: row.publisher } : {}),
    sourceUrl: category.sourceUrl,
    sourceLabel: category.sourceLabel,
    sourceConfidence: category.sourceConfidence,
    ...(notes ? { notes } : {}),
  };
}

function finalize(records: RawAwardRecord[], prizeName: string) {
  const seen = new Set<string>();
  for (const record of records) {
    const key = `${record.year}:${record.status}:${slugify(record.title)}`;
    if (seen.has(key)) throw new Error(`Duplicate ${prizeName} row: ${record.year} ${record.title}`);
    seen.add(key);
  }
  records.sort((a, b) => b.year - a.year || a.status.localeCompare(b.status) || a.title.localeCompare(b.title));
}

/** One table row as a `PrizeRow`; undefined for "No award" rows and rows without a title. */
export function rowFromCells(
  year: number,
  authorCell: WikiGridCell | undefined,
  titleCell: WikiGridCell | undefined,
  status: RawAwardRecordStatus,
  extra: Partial<PrizeRow> = {},
): PrizeRow | undefined {
  if (!authorCell || !titleCell) return undefined;
  const title = cleanTitleText(titleCell.text);
  if (!isLikelyTitle(title) || /^no award$/i.test(title)) return undefined;
  const authors = authorCellText(authorCell)
    .split(/\s+(?:and|&)\s+|;\s*/)
    .map((name) => name.trim())
    .filter(Boolean);
  if (!authors.length) throw new Error(`${year} ${title}: row without an author.`);
  const titleTarget = wikiLinkTarget(titleCell.raw);
  const authorTarget = wikiLinkTarget(authorCell.raw);
  return {
    year,
    title,
    authors,
    status,
    rawTitle: titleCell.raw,
    ...(titleTarget ? { titleTarget } : {}),
    ...(authorTarget ? { authorTarget } : {}),
    ...extra,
  };
}

export type WikipediaPrizeImport = {
  prizeId: string;
  categoryId: string;
  outputFile: string;
  importer: string;
  sourcePage: string;
  extract: (wikitext: string) => PrizeRow[];
  /** Set for single-form prizes; otherwise each row's form is looked up. */
  fixedBookType?: BookType;
  /** Fewest rows the source must yield before anything is written. */
  minimumSourceRows: number;
};

/** Shared `main()` body: fetch (or read `--wikitext <file>`), extract, settle form, write. */
export async function runWikipediaPrizeImport(config: WikipediaPrizeImport) {
  const registry = await readPrizeRegistry();
  const prize = registry.find((entry) => entry.id === config.prizeId);
  const category = prize?.categories.find((entry) => entry.id === config.categoryId);
  if (!prize || !category) throw new Error(`Missing ${config.prizeId} / ${config.categoryId} entry in sources/prizes.json`);

  const fileArgIndex = process.argv.indexOf("--wikitext");
  const wikitext = fileArgIndex >= 0 && process.argv[fileArgIndex + 1]
    ? await fs.readFile(process.argv[fileArgIndex + 1], "utf8")
    : await fetchMediaWikiWikitext(config.sourcePage);
  const rows = config.extract(wikitext);
  if (rows.length < config.minimumSourceRows) {
    throw new Error(`${config.prizeId}: source gave ${rows.length} rows, expected at least ${config.minimumSourceRows}.`);
  }

  if (config.fixedBookType) {
    const records = buildFixedFormRecords(prize, category, rows, config.fixedBookType);
    await writeRawAwardRecords(config.outputFile, records, {
      importer: config.importer,
      source: category.sourceLabel,
      sourceUrl: category.sourceUrl,
      records: records.length,
      winners: records.filter((record) => record.status === "winner").length,
      yearRange: yearRange(records),
    });
    console.log(`Imported ${records.length} ${prize.name} records (${yearRange(records)}).`);
    return;
  }

  const lookups = await loadFormLookups(rows, {
    refresh: process.argv.includes("--refresh-wiki-cache"),
    excludeAwardIds: [config.prizeId],
  });
  const result = buildMixedFormRecords(prize, category, rows, lookups);
  if (!result.records.length) throw new Error(`Parser for ${config.prizeId} returned 0 records.`);
  const summary = summarizeMixedForm(result);
  await writeRawAwardRecords(config.outputFile, result.records, {
    importer: config.importer,
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    formSources: "Source row, then the linked Wikipedia article for the title, then the author's article, then the same book in a fiction-only or nonfiction-only prize category already in data/raw/award-records (see notes on each record).",
    ...summary,
  });
  console.log(
    `Imported ${summary.records} ${prize.name} records (${summary.fiction} fiction, ${summary.nonfiction} nonfiction, ${summary.yearRange}). ` +
      `${summary.sourceRows} source rows; left out ${summary.omittedPoetry} poetry, ${summary.omittedDrama} drama, ` +
      `${summary.omittedUnclearForm} unclear form (${summary.omittedConflictingForm} conflicting).`,
  );
}
