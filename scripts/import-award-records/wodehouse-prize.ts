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

const PRIZE_ID = "wodehouse-prize";
const CATEGORY_ID = "wodehouse-prize";
const OUTPUT_FILE = "wodehouse-prize.json";
const SOURCE_PAGE = "Bollinger_Everyman_Wodehouse_Prize";

export type WodehouseRow = {
  year: number;
  status: RawAwardRecordStatus;
  title: string;
  authors: string[];
  publisher: string;
  /** The Wikipedia article the title cell links to, if any. */
  titleTarget?: string;
  /** The Wikipedia article the first author's name links to, if any. */
  authorTarget?: string;
};

export type WodehouseLookups = {
  /** Form lookups for title link targets, from `fetchBookForms`. */
  titleForms?: Map<string, BookFormLookup>;
  /** Author articles, from `fetchWikiArticles`, used only when the title has no article of its own. */
  authorArticles?: Map<string, WikiArticle>;
};

type FormFinding = { year: number; title: string; author: string; form: BookForm; url: string; phrase?: string };

export type WodehouseParseResult = {
  records: RawAwardRecord[];
  /** Years the table marks "Not awarded". */
  noAwardYears: number[];
  /** Rows set to nonfiction from Wikipedia article evidence. */
  nonfictionRows: FormFinding[];
  /** Rows whose article evidence says poetry or drama; they stay in as fiction. */
  poetryOrDramaRows: FormFinding[];
};

/**
 * Reads the "Winners and shortlists" table: Year (rowspanned header),
 * Author(s), Title, Publisher, Result, Ref. The Result cell is usually
 * rowspanned over the shortlist, so it carries down until a new one appears.
 * "Winner (tie)" (2016) becomes co_winner; "Not awarded" rows (2018) give no
 * row. A year can have a shortlist but no winner yet (the newest year).
 */
export function extractWodehouseRows(wikitext: string): { rows: WodehouseRow[]; noAwardYears: number[] } {
  const start = wikitext.search(/==\s*Winners and shortlists\s*==/i);
  if (start === -1) throw new Error("Could not find the Wodehouse Prize winners and shortlists section.");
  const rest = wikitext.slice(start);
  const end = rest.slice(2).search(/\n==\s*[^=]/);
  const section = stripWikiNotes(end === -1 ? rest : rest.slice(0, end + 2));

  const rows: WodehouseRow[] = [];
  const noAwardYears: number[] = [];
  for (const table of extractWikitables(section)) {
    let year: number | undefined;
    let result = "";
    for (const row of parseWikitableRows(table)) {
      const cells = [...row.cells];
      if (!cells.length) continue;
      if (cells[0].header) {
        const match = plain(cells[0].text).match(/^(\d{4})\b/);
        if (!match) continue; // column header row
        year = Number(match[1]);
        result = "";
        cells.shift();
      }
      if (!year) continue;
      if (cells.length && /^not awarded$/i.test(plain(cells[0].text))) {
        noAwardYears.push(year);
        continue;
      }
      if (cells.length < 2) continue;
      if (cells.length >= 4) result = plain(cells[3].text);
      const status = statusFor(result, year);
      const authorParts = cells[0].text.split(/<br\s*\/?>/i);
      const authors = authorParts.flatMap((part) => normalizeAuthorList(plain(part).replace(/^(?:and|&)\s+/i, "")));
      const title = plain(cells[1].text);
      const publisher = cells[2] ? plain(cells[2].text) : "";
      if (!authors.length || !isLikelyTitle(title)) continue;
      const titleTarget = wikiLinkTarget(cells[1].text);
      // Only the first author's own name: "{{sortname|...}} & [[Second Author]]" must not give the second link.
      const authorTarget = wikiLinkTarget(authorParts[0].split(/\s+(?:&|and)\s+/)[0]);
      rows.push({
        year,
        status,
        title,
        authors,
        publisher,
        ...(titleTarget ? { titleTarget } : {}),
        ...(authorTarget ? { authorTarget } : {}),
      });
    }
  }
  return { rows, noAwardYears };
}

/**
 * Builds the records. Every row is fiction by default (a comic fiction prize).
 * With lookups, a row becomes nonfiction only when the title's own Wikipedia
 * article, or failing that the author's article, says so; the record's notes
 * cite the article. Poetry or drama evidence is reported but does not change
 * the row.
 */
export function parseWodehousePrize(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
  lookups: WodehouseLookups = {},
): WodehouseParseResult {
  const { rows, noAwardYears } = extractWodehouseRows(wikitext);
  const records: RawAwardRecord[] = [];
  const nonfictionRows: FormFinding[] = [];
  const poetryOrDramaRows: FormFinding[] = [];

  for (const row of rows) {
    const evidence = formEvidence(row, lookups);
    const finding = evidence ? { year: row.year, title: row.title, author: row.authors.join("; "), ...evidence } : undefined;
    let note: string | undefined;
    if (finding?.form === "nonfiction") {
      nonfictionRows.push(finding);
      note = finding.phrase
        ? `Form from: ${finding.url} (the author's article calls it "${finding.phrase}").`
        : `Form from: ${finding.url}`;
    } else if (finding && (finding.form === "poetry" || finding.form === "drama")) {
      poetryOrDramaRows.push(finding);
    }
    records.push({
      awardId: prize.id,
      awardName: prize.name,
      categoryId: category.id,
      categoryName: category.name,
      bookType: finding?.form === "nonfiction" ? "nonfiction" : "fiction",
      year: row.year,
      status: row.status,
      title: row.title,
      authors: row.authors,
      ...(row.publisher ? { publisher: row.publisher } : {}),
      sourceUrl: category.sourceUrl,
      sourceLabel: category.sourceLabel,
      sourceConfidence: category.sourceConfidence,
      ...(note ? { notes: note } : {}),
    });
  }

  const seen = new Set<string>();
  for (const record of records) {
    const key = `${record.year}:${slugify(record.title)}`;
    if (seen.has(key)) throw new Error(`Duplicate Wodehouse Prize row: ${record.year} ${record.title}`);
    seen.add(key);
  }
  const rank = (status: string) => (status === "winner" || status === "co_winner" ? 0 : 1);
  records.sort((a, b) => b.year - a.year || rank(a.status) - rank(b.status) || a.title.localeCompare(b.title));
  return { records, noAwardYears, nonfictionRows, poetryOrDramaRows };
}

function formEvidence(row: WodehouseRow, lookups: WodehouseLookups): { form: BookForm; url: string; phrase?: string } | undefined {
  const titleLookup = row.titleTarget ? lookups.titleForms?.get(row.titleTarget) : undefined;
  if (titleLookup?.usable) {
    return titleLookup.form && titleLookup.url ? { form: titleLookup.form, url: titleLookup.url } : undefined;
  }
  const authorArticle = row.authorTarget ? lookups.authorArticles?.get(row.authorTarget) : undefined;
  if (!authorArticle?.wikitext || authorArticle.missing || authorArticle.redirectedAway) return undefined;
  const found = findTitleFormInAuthorArticle(authorArticle.wikitext, row.title);
  return found ? { form: found.form, url: authorArticle.url, phrase: found.phrase } : undefined;
}

function statusFor(result: string, year: number): RawAwardRecordStatus {
  if (/^winner\s*\(tie\)$/i.test(result)) return "co_winner";
  if (/^winner$/i.test(result)) return "winner";
  if (/^shortlisted$/i.test(result)) return "shortlist";
  throw new Error(`Wodehouse Prize ${year}: unrecognised result ${JSON.stringify(result)}.`);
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

  const { rows } = extractWodehouseRows(wikitext);
  const titleForms = await fetchBookForms(
    rows.filter((row) => row.titleTarget).map((row) => ({ target: row.titleTarget!, author: row.authors[0] })),
    { refresh },
  );
  const authorTargets = rows
    .filter((row) => row.authorTarget && !(row.titleTarget && titleForms.get(row.titleTarget)?.usable))
    .map((row) => row.authorTarget!);
  const authorArticles = await fetchWikiArticles(authorTargets, { refresh });

  const { records, noAwardYears, nonfictionRows, poetryOrDramaRows } = parseWodehousePrize(prize, category, wikitext, {
    titleForms,
    authorArticles,
  });
  if (!records.length) throw new Error(`Parser for ${PRIZE_ID} returned 0 records.`);
  const years = records.map((record) => record.year);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/wodehouse-prize.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    formSources: "Fiction by default; nonfiction only where the title's Wikipedia article, or the author's article, says so (see notes on each record).",
    records: records.length,
    winners: records.filter((r) => r.status === "winner" || r.status === "co_winner").length,
    shortlisted: records.filter((r) => r.status === "shortlist").length,
    fiction: records.filter((r) => r.bookType === "fiction").length,
    nonfiction: records.filter((r) => r.bookType === "nonfiction").length,
    noAwardYears,
    yearRange: `${Math.min(...years)}-${Math.max(...years)}`,
  });
  for (const row of nonfictionRows) console.log(`Nonfiction: ${row.year} ${row.title} (${row.author}) <- ${row.url}${row.phrase ? ` "${row.phrase}"` : ""}`);
  for (const row of poetryOrDramaRows) console.log(`Kept as fiction despite ${row.form} evidence: ${row.year} ${row.title} (${row.author}) <- ${row.url}`);
  console.log(`Imported ${records.length} ${prize.name} records into ${OUTPUT_FILE}. No award: ${noAwardYears.join(", ") || "none"}.`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
