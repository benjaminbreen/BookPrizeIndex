import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { BrowseBookRow, BrowseData } from "../lib/browse-types";
import { BOOK_TYPES, bookTypeLabel, effectiveBookType, type BookType } from "../lib/book-type";
import type { PrizeRegistryEntry } from "../lib/award-records";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

type RawImportReport = {
  generatedAt?: string;
  files?: Array<{ file: string; records: number }>;
  totals?: {
    records?: number;
    awards?: number;
    categories?: number;
    recordsMissingSourceUrl?: number;
    duplicateCanonicalKeys?: number;
    semanticQualityIssues?: number;
    registryIssues?: number;
  };
};

type CatalogQualityReport = {
  generatedAt?: string;
  totalBooks?: number;
  hardIssueCount?: number;
  totals?: {
    unresolvedDuplicateGroups?: number;
    possiblyTruncatedSummaries?: number;
  };
};

type SemanticIndexReport = {
  generatedAt?: string;
  embeddingModel?: string;
  dimensions?: number;
  books?: number;
};

async function readJsonOptional<T>(filePath: string): Promise<T | null> {
  try {
    return JSON.parse(await fs.readFile(filePath, "utf8")) as T;
  } catch {
    return null;
  }
}

function pct(count: number, total: number) {
  if (!total) return "0.0%";
  return `${((count / total) * 100).toFixed(1)}%`;
}

const COVERAGE_FIELDS = [
  ["ISBN-13", (book: BrowseBookRow) => book.hasIsbn],
  ["Summaries", (book: BrowseBookRow) => book.hasSummary],
  ["Covers", (book: BrowseBookRow) => book.hasCover],
  ["Publishers", (book: BrowseBookRow) => book.hasPublisher],
  ["Imprints", (book: BrowseBookRow) => Boolean(book.imprintId)],
  ["Page counts", (book: BrowseBookRow) => book.hasPageCount],
  ["LoC Shelf", (book: BrowseBookRow) => Boolean(book.hasLibraryShelfPlacement)],
  ["Topics", (book: BrowseBookRow) => book.topics.length > 0],
] as const;

type CoverageColumn = {
  label: string;
  books: number;
  englishReadable: number;
  fields: Record<string, { count: number; percent: string }>;
};

function coverageColumn(label: string, books: BrowseBookRow[]): CoverageColumn {
  const fields: CoverageColumn["fields"] = {};
  for (const [name, test] of COVERAGE_FIELDS) {
    const count = books.filter(test).length;
    fields[name] = { count, percent: pct(count, books.length) };
  }
  return {
    label,
    books: books.length,
    englishReadable: books.filter((book) => book.readableInEnglish).length,
    fields,
  };
}

/** Coverage for the whole catalog, then for each book type that has books. */
export function coverageByBookType(books: BrowseBookRow[]): CoverageColumn[] {
  const byType = new Map<BookType, BrowseBookRow[]>();
  for (const book of books) {
    const type = effectiveBookType(book.bookType);
    byType.set(type, [...(byType.get(type) ?? []), book]);
  }
  return [
    coverageColumn("All", books),
    ...BOOK_TYPES.filter((type) => byType.has(type)).map((type) => coverageColumn(bookTypeLabel(type), byType.get(type)!)),
  ];
}

function formatCoverageTable(columns: CoverageColumn[]) {
  const labelWidth = 16;
  const columnWidth = 17;
  const cell = (value: string) => value.padStart(columnWidth);
  const lines = [
    `${"".padEnd(labelWidth)}${columns.map((column) => cell(column.label)).join("")}`,
    `${"Books".padEnd(labelWidth)}${columns.map((column) => cell(column.books.toLocaleString("en-US"))).join("")}`,
  ];
  for (const [name] of COVERAGE_FIELDS) {
    lines.push(
      `${name.padEnd(labelWidth)}${columns
        .map((column) => cell(`${column.fields[name].count.toLocaleString("en-US")} (${column.fields[name].percent})`))
        .join("")}`,
    );
  }
  return lines.map((line) => `  ${line}`);
}

export async function collectCorpusStatus(repoRoot = root) {
  const [browse, prizes, rawImportReport, qualityReport, semanticReport, rawDirEntries] = await Promise.all([
    readJsonOptional<BrowseData>(path.join(repoRoot, "data", "public", "browse.json")),
    readJsonOptional<PrizeRegistryEntry[]>(path.join(repoRoot, "sources", "prizes.json")),
    readJsonOptional<RawImportReport>(path.join(repoRoot, "data", "raw", "award-records", "import-report.json")),
    readJsonOptional<CatalogQualityReport>(path.join(repoRoot, "data", "reports", "catalog-quality-report.json")),
    readJsonOptional<SemanticIndexReport>(path.join(repoRoot, "data", "reports", "book-semantic-index-report.json")),
    fs.readdir(path.join(repoRoot, "data", "raw", "award-records")).catch(() => [] as string[]),
  ]);

  const rawFiles = rawDirEntries.filter((file) => file.endsWith(".json") && file !== "import-report.json");
  const books = browse?.books ?? [];
  const totalBooks = books.length;
  const englishReadable = books.filter((book) => book.readableInEnglish).length;
  const withIsbn = books.filter((book) => book.hasIsbn).length;
  const withSummary = books.filter((book) => book.hasSummary).length;
  const withCover = books.filter((book) => book.hasCover).length;
  const withPageCount = books.filter((book) => book.hasPageCount).length;
  const withPublisher = books.filter((book) => book.hasPublisher).length;
  const withImprint = books.filter((book) => Boolean(book.imprintId)).length;
  const withShelf = books.filter((book) => book.hasLibraryShelfPlacement).length;

  return {
    generatedAt: browse?.generatedAt ?? null,
    catalog: {
      books: browse?.stats.books ?? totalBooks,
      appearances: browse?.stats.appearances ?? 0,
      programs: browse?.stats.programs ?? 0,
      prizes: browse?.stats.prizes ?? 0,
      imprints: browse?.stats.imprints ?? 0,
      englishReadable,
      untranslatedNonEnglish: totalBooks - englishReadable,
    },
    registry: {
      prizes: prizes?.length ?? 0,
      registeredCategories: (prizes ?? []).reduce((sum, prize) => sum + (prize.categories?.length ?? 0), 0),
      rawRecordFiles: rawFiles.length,
      rawRecordsReported: rawImportReport?.totals?.records ?? null,
      rawReportGeneratedAt: rawImportReport?.generatedAt ?? null,
    },
    coverage: {
      isbn13: { count: withIsbn, percent: pct(withIsbn, totalBooks) },
      summary: { count: withSummary, percent: pct(withSummary, totalBooks) },
      cover: { count: withCover, percent: pct(withCover, totalBooks) },
      pageCount: { count: withPageCount, percent: pct(withPageCount, totalBooks) },
      publisher: { count: withPublisher, percent: pct(withPublisher, totalBooks) },
      imprint: { count: withImprint, percent: pct(withImprint, totalBooks) },
      libraryShelf: { count: withShelf, percent: pct(withShelf, totalBooks) },
    },
    quality: {
      hardIssues: qualityReport?.hardIssueCount ?? null,
      unresolvedDuplicateGroups: qualityReport?.totals?.unresolvedDuplicateGroups ?? null,
      possiblyTruncatedSummaries: qualityReport?.totals?.possiblyTruncatedSummaries ?? null,
      generatedAt: qualityReport?.generatedAt ?? null,
    },
    coverageByBookType: coverageByBookType(books),
    semanticIndex: {
      books: semanticReport?.books ?? null,
      missingBooks: semanticReport?.books == null ? null : Math.max(0, totalBooks - semanticReport.books),
      embeddingModel: semanticReport?.embeddingModel ?? null,
      dimensions: semanticReport?.dimensions ?? null,
      generatedAt: semanticReport?.generatedAt ?? null,
    },
  };
}

async function main() {
  const status = await collectCorpusStatus();
  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(status, null, 2));
    return;
  }

  const { catalog, registry, quality, semanticIndex } = status;
  console.log("The Book Prize Index — Live Corpus Status");
  console.log("=========================================");
  console.log(`Catalog built:     ${status.generatedAt ?? "unknown"}`);
  console.log(`Books:             ${catalog.books.toLocaleString("en-US")} (${catalog.englishReadable.toLocaleString("en-US")} readable in English, ${catalog.untranslatedNonEnglish.toLocaleString("en-US")} untranslated)`);
  console.log(`Appearances:       ${catalog.appearances.toLocaleString("en-US")}`);
  console.log(`Award programs:    ${catalog.programs} (${catalog.prizes} categories; ${registry.rawRecordFiles} raw record files; ${registry.prizes} registered in prizes.json)`);
  console.log(`Imprints:          ${catalog.imprints}`);
  console.log("");
  console.log("Metadata coverage by book type:");
  for (const line of formatCoverageTable(status.coverageByBookType)) console.log(line);
  console.log("");
  console.log(`Quality report:    ${quality.hardIssues ?? "unknown"} hard issues (${quality.generatedAt ?? "not built"})`);
  console.log(`Semantic index:    ${semanticIndex.books?.toLocaleString("en-US") ?? "unknown"} books (${semanticIndex.embeddingModel ?? "unknown"}, ${semanticIndex.dimensions ?? "?"}d, ${semanticIndex.generatedAt ?? "not built"})`);
  if (semanticIndex.missingBooks) {
    console.log(`                   STALE: ${semanticIndex.missingBooks.toLocaleString("en-US")} catalog books are not in the index; semantic search cannot return them until \`npm run semantic:index\` is rerun.`);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
