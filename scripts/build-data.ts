import fs from "node:fs/promises";
import path from "node:path";
import XLSX from "xlsx";
import type { RawAwardRecord, RawAwardRecordSourceConfidence, RawAwardRecordStatus } from "../lib/award-records";
import {
  effectiveBookTypes,
  fallbackSubjectForBookType,
  type BookType,
} from "../lib/book-type";
import {
  applyAwardProgramMetadata,
  buildAwardPrograms,
  findPrizeRegistryEntry,
  findPrizeRegistryCategory,
  mergeDuplicateAwardCategories,
  type PrizeRegistryFileEntry,
} from "./build/award-programs";
import { applyAwardSubmissions, readAwardSubmissions } from "./build/award-submissions";
import { buildBrowseData, buildSurpriseWinners } from "./build/browse-data";
import { buildLibraryShelf, type LibraryClassDefinition } from "./build/library-shelf";
import { writePublicCatalogArtifacts } from "./build/public-catalog-artifacts";
import { writeAggregateQaArtifact, writeRowQaArtifact } from "./build/qa-artifacts";
import { applyCuration, applySourcePatches, isTrustedWikipediaBookEvidence, mergeObject, readCuration, readEnrichment, removeNullFields, type CurationFile } from "./build/curation";
import { cacheDataDir, publicDataDir, rawAwardRecordsDir, reportsDataDir, sourcesDir, staticBookDetailsDir, staticDataDir } from "./build/paths";
import { authorPlatformLinksFor } from "../lib/author-platform-links";
import { createShelfNeighborhoodLookup } from "../lib/library-shelf-neighborhood";
import { recognitionScore, recognitionWeight, type RecognitionItem } from "../lib/recognition-score";
import { cleanCatalogSummary, cleanDisplaySummary } from "./build/summary-cleaning";
import {
  applySubjectEvidenceDecisions,
  buildSubjectReviewReport,
  buildSuspiciousSubjectTopicReport,
  buildTopicSummary,
  classifyBooksBySubject,
  classifyBooksByTopic,
  readSubjectDefinitions,
  readSubjectMapRules,
  readTopicDefinitions,
  validateTaxonomy,
  type GeneratedSubjectsFile,
  type GeneratedTopicsFile,
} from "./build/taxonomy";
import { buildCanonicalTitleResolver, distinctPairKey, type CanonicalTitleResolver, type TitleCandidate } from "./build/title-resolver";
import { clean, slugify } from "./build/text";
import { isGrosslyImplausiblePublicationYear } from "./build/publication-year";
import type {
  Award,
  AwardAppearance,
  AwardEdition,
  AwardStatus,
  Book,
  BookStats,
  Imprint,
  Person,
  PublicData,
  Publisher,
  SourceRef,
  SubjectSummary,
  WikipediaBookEvidence,
} from "../lib/types";

type ManifestEntry = {
  id: string;
  label: string;
  file: string;
  type: "xlsx" | "json";
  sourceSheet?: string;
  appearancesSheet?: string;
  notes?: string;
  mappings: Record<string, string>;
};

type RawAppearanceRow = {
  Imprint?: string;
  Year?: number | string;
  Author?: string;
  Title?: string;
  "Award short"?: string;
  Status?: string;
  Award?: string;
};

async function readLibraryClassDefinitions(): Promise<LibraryClassDefinition[]> {
  try {
    const parsed = JSON.parse(
      await fs.readFile(path.join(sourcesDir, "library-of-congress-classes.json"), "utf8"),
    ) as { classes?: LibraryClassDefinition[] };
    return parsed.classes ?? [];
  } catch {
    return [];
  }
}

type WikipediaGeneratedFile = CurationFile & {
  wikipediaEvidence?: Record<string, WikipediaBookEvidence>;
};

type BookAliasFile = {
  generatedAt?: string | null;
  notes?: string;
  aliases?: Array<{
    canonicalBookId: string;
    duplicateBookIds: string[];
    reason?: string;
  }>;
};

function normalizeStatus(status: string): { status: AwardStatus; rank: number; isTie: boolean } {
  const value = status.toLowerCase();
  const isTie = /\b(co-|joint|tie|tied)\b/.test(value);
  if (value.includes("winner")) return { status: isTie ? "co_winner" : "winner", rank: 1, isTie };
  if (value.includes("finalist")) return { status: "finalist", rank: 2, isTie };
  if (value.includes("shortlist") || value.includes("short-listed") || value.includes("short listed")) {
    return { status: "shortlist", rank: 3, isTie };
  }
  if (value.includes("longlist") || value.includes("long-listed") || value.includes("long listed")) {
    return { status: "longlist", rank: 4, isTie };
  }
  if (value.includes("honor") || value.includes("honour")) return { status: "honorable_mention", rank: 5, isTie };
  if (value.includes("commended")) return { status: "commended", rank: 6, isTie };
  if (value.includes("notable")) return { status: "notable", rank: 7, isTie };
  return { status: "unknown", rank: 99, isTie };
}

function normalizeRawStatus(status: RawAwardRecordStatus): { status: AwardStatus; rank: number; isTie: boolean } {
  if (status === "co_winner") return { status, rank: 1, isTie: true };
  if (status === "winner") return { status, rank: 1, isTie: false };
  if (status === "finalist") return { status, rank: 2, isTie: false };
  if (status === "shortlist") return { status, rank: 3, isTie: false };
  if (status === "longlist") return { status, rank: 4, isTie: false };
  if (status === "honorable_mention") return { status, rank: 5, isTie: false };
  if (status === "commended") return { status, rank: 6, isTie: false };
  return { status: "unknown", rank: 99, isTie: false };
}

function compareBookStats(a: BookStats, b: BookStats) {
  return (
    b.score - a.score ||
    b.majorWins - a.majorWins ||
    b.wins - a.wins ||
    b.majorShortlists - a.majorShortlists ||
    b.normalShortlists - a.normalShortlists ||
    b.majorLonglists - a.majorLonglists ||
    b.normalLonglists - a.normalLonglists ||
    a.bookId.localeCompare(b.bookId)
  );
}

function splitPeople(authorText: string): Person[] {
  return authorText
    .split(/\s+(?:and|&)\s+|,\s+(?=[A-Z][^,]+$)/)
    .map(clean)
    .filter(Boolean)
    .map((name) => ({ id: `person-${slugify(name)}`, name }));
}

function inferSubjects(awardName: string, title: string): string[] {
  const text = `${awardName} ${title}`.toLowerCase();
  const subjects = new Set<string>();
  if (text.includes("history") || text.includes("bancroft") || text.includes("cundill")) subjects.add("History");
  if (text.includes("biography")) subjects.add("Biography");
  if (text.includes("memoir")) subjects.add("Memoir & Autobiography");
  if (text.includes("science")) subjects.add("Science");
  if (text.includes("medicine") || text.includes("virology") || text.includes("vagina")) subjects.add("Medicine & Public Health");
  if (text.includes("american") || text.includes("mexican")) subjects.add("American History");
  if (text.includes("global") || text.includes("world") || text.includes("empire")) subjects.add("World History");
  if (text.includes("politic") || text.includes("government")) subjects.add("Politics & Government");
  if (text.includes("society") || text.includes("social")) subjects.add("Society & Culture");
  return [...subjects];
}

async function importRawAwardRecords({
  books,
  awards,
  editions,
  appearances,
  imprints,
  publishers,
  sources,
  generatedAt,
  titleResolver,
  prizeRegistry,
}: {
  books: Map<string, Book>;
  awards: Map<string, Award>;
  editions: Map<string, AwardEdition>;
  appearances: Map<string, AwardAppearance>;
  imprints: Map<string, Imprint>;
  publishers: Map<string, Publisher>;
  sources: Map<string, SourceRef>;
  generatedAt: string;
  titleResolver: CanonicalTitleResolver;
  prizeRegistry: PrizeRegistryFileEntry[];
}) {
  let files: string[] = [];
  try {
    files = (await fs.readdir(rawAwardRecordsDir)).filter((file) => file.endsWith(".json") && file !== "import-report.json").sort();
  } catch {
    return;
  }

  for (const file of files) {
    const parsed = JSON.parse(await fs.readFile(path.join(rawAwardRecordsDir, file), "utf8")) as { records?: RawAwardRecord[] };
    for (const record of parsed.records ?? []) {
      const registryPrize = findPrizeRegistryEntry(prizeRegistry, record.awardId);
      const registryCategory = findPrizeRegistryCategory(prizeRegistry, record.awardId, record.categoryId);
      const recordBookType = record.bookType ?? registryCategory?.bookType ?? registryPrize?.bookType;
      const authors = record.authors.map(clean).filter(Boolean);
      const title = titleResolver.resolve(record.title, authors, recordBookType);
      if (!title || isInvalidRawBookTitle(title) || !authors.length || !record.year || !record.categoryName) continue;

      const authorText = authors.join(" and ");
      const authorPeople = authors.map((name) => ({ id: `person-${slugify(name)}`, name }));
      const bookSlug = slugify(`${title}-${authorText}`);
      const bookId = `book-${bookSlug}`;
      const awardName = displayAwardName(record);
      const awardSlug = slugify(awardName);
      const awardId = `award-${awardSlug}`;
      const editionId = `edition-${awardSlug}-${record.year}`;
      const sourceId = sourceIdForRawRecord(record);
      const sourceIds = [sourceId];

      if (!sources.has(sourceId)) {
        sources.set(sourceId, {
          id: sourceId,
          label: record.sourceLabel || `${awardName} source`,
          url: record.sourceUrl,
          accessedAt: generatedAt,
          confidence: mapRawSourceConfidence(record.sourceConfidence),
          field: "award",
          note: record.notes,
        });
      }

      const publisherId = record.publisher ? `publisher-${slugify(record.publisher)}` : undefined;
      if (publisherId && !publishers.has(publisherId)) {
        publishers.set(publisherId, {
          id: publisherId,
          name: record.publisher!,
          sourceIds,
        });
      }

      const imprintId = record.imprint ? `imprint-${slugify(record.imprint)}` : undefined;
      if (imprintId && !imprints.has(imprintId)) {
        imprints.set(imprintId, {
          id: imprintId,
          name: record.imprint!,
          publisherId,
          sourceIds,
        });
      }

      if (!books.has(bookId)) {
        const initialSubjects = recordBookType && recordBookType !== "nonfiction"
          ? []
          : inferSubjects(awardName, title);
        books.set(bookId, {
          id: bookId,
          slug: bookSlug,
          title,
          authors: authorPeople,
          publisherId,
          imprintId,
          isbn13: [],
          ...languageFieldsForRecord(record),
          ...(record.translators?.length ? { translators: [...record.translators] } : {}),
          ...(recordBookType ? { bookType: recordBookType, bookTypes: [recordBookType] } : {}),
          subjects: initialSubjects,
          topics: [],
          centralFigures: [],
          links: {
            amazon: `https://www.amazon.com/s?k=${encodeURIComponent(`${title} ${authorText}`)}`,
            bookshop: `https://bookshop.org/search?keywords=${encodeURIComponent(`${title} ${authorText}`)}`,
            indiebound: `https://www.indiebound.org/search/book?keys=${encodeURIComponent(`${title} ${authorText}`)}`,
            worldcat: `https://search.worldcat.org/search?q=${encodeURIComponent(`${title} ${authorText}`)}`,
          },
          sourceIds,
        });
      } else {
        const book = books.get(bookId)!;
        if (hasDisplayArtifact(book.title) && !hasDisplayArtifact(title)) {
          book.title = title;
        }
        if (book.authors.some((author) => hasDisplayArtifact(author.name)) && authorPeople.every((author) => !hasDisplayArtifact(author.name))) {
          book.authors = authorPeople;
        }
        if (!book.publisherId && publisherId) book.publisherId = publisherId;
        if (!book.imprintId && imprintId) book.imprintId = imprintId;
        mergeLanguageFields(book, record);
        if (record.translators?.length) {
          book.translators = [...new Set([...(book.translators ?? []), ...record.translators])];
        }
        mergeBookTypeFields(book, recordBookType);
        book.sourceIds = [...new Set([...book.sourceIds, sourceId])];
        if (!recordBookType || recordBookType === "nonfiction") {
          book.subjects = [...new Set([...book.subjects, ...inferSubjects(awardName, title)])];
        }
      }

      if (!awards.has(awardId)) {
        const subjectAreas = recordBookType && recordBookType !== "nonfiction"
          ? [fallbackSubjectForBookType(recordBookType)]
          : inferSubjects(awardName, "").filter((subject) => subject !== "Nonfiction");
        awards.set(awardId, {
          id: awardId,
          slug: awardSlug,
          name: awardName,
          programId: record.awardId,
          categoryName: displayCategoryName(record.categoryName),
          categoryYears: registryCategory?.activeYears,
          shortName: shortAwardName(record),
          organization: organizationForRawAward(record),
          awardType: registryCategory?.awardType ?? registryPrize?.awardType ?? "award",
          ...(recordBookType ? { bookType: recordBookType } : {}),
          subjectAreas: subjectAreas.length ? subjectAreas : ["Nonfiction"],
          links: {
            official: record.notes?.match(/https?:\/\/\S+/)?.[0],
          },
          sourceIds,
        });
      } else {
        const award = awards.get(awardId)!;
        award.programId ??= record.awardId;
        award.categoryName ??= displayCategoryName(record.categoryName);
        award.categoryYears ??= registryCategory?.activeYears;
        award.shortName ??= shortAwardName(record);
        award.organization ??= organizationForRawAward(record);
        award.awardType ??= registryCategory?.awardType ?? registryPrize?.awardType ?? "award";
        award.bookType ??= recordBookType;
        award.sourceIds = [...new Set([...award.sourceIds, sourceId])];
      }

      if (!editions.has(editionId)) {
        editions.set(editionId, {
          id: editionId,
          awardId,
          year: record.year,
          category: record.categoryName,
          announcementUrl: record.sourceUrl,
          sourceIds,
        });
      }

      const normalized = normalizeRawStatus(record.status);
      const appearanceId = `appearance-${bookSlug}-${awardSlug}-${record.year}-${slugify(record.status)}`;
      appearances.set(appearanceId, {
        id: appearanceId,
        bookId,
        awardId,
        awardEditionId: editionId,
        year: record.year,
        status: normalized.status,
        originalStatus: record.status,
        statusRank: normalized.rank,
        isTie: normalized.isTie,
        sourceUrl: record.sourceUrl,
        sourceIds,
      });
    }
  }
}

function isInvalidRawBookTitle(title: string) {
  return /^(winner|co[-\s]?winner|finalist|shortlist|shortlisted|longlist|longlisted|honou?rable mention|notable)$/i.test(clean(title));
}

function hasDisplayArtifact(value: string) {
  return (
    /^\s*[:;,|]/.test(value) ||
    /\|\s*$/.test(value) ||
    /\[\[|\]\]|\{\{|\}\}/.test(value) ||
    /\b(?:bgcolor|rowspan|colspan|data-sort-value|scope|style)\s*=/i.test(value) ||
    /<\/?[a-z][^>]*>/i.test(value) ||
    /&(?:#\d+|#x[\da-f]+|[a-z][a-z\d]+);/i.test(value)
  );
}

/**
 * Language fields for a book first seen via this record. Records with no
 * originalLanguage are anglophone-prize records, which is the whole pre-existing
 * corpus — leave the fields unset so "absent" keeps meaning English.
 */
function languageFieldsForRecord(record: RawAwardRecord): Partial<Book> {
  const language = record.originalLanguage;
  if (!language || language === "en") return {};
  const english = record.englishEdition;
  const fields: Partial<Book> = {
    originalLanguage: language,
    hasEnglishEdition: english?.status === "confirmed",
  };
  if (english?.status === "confirmed" && (english.title || english.year || english.publisher)) {
    fields.englishEdition = {
      ...(english.title ? { title: english.title } : {}),
      ...(english.year ? { year: english.year } : {}),
      ...(english.publisher ? { publisher: english.publisher } : {}),
      ...(english.isbn13 ? { isbn13: english.isbn13 } : {}),
    };
  }
  return fields;
}

/**
 * Merge language evidence from an additional record for a book we already have.
 * Availability is a disjunction: one anglophone appearance, or one confirmed
 * translation from any award, is enough to make the book readable in English.
 */
function mergeLanguageFields(book: Book, record: RawAwardRecord) {
  const language = record.originalLanguage;
  if (!language || language === "en") {
    // An anglophone-prize appearance proves an English edition exists, but says
    // nothing about what language the work was written in — a translated book can
    // win an English-language prize, and it is still a translation.
    book.hasEnglishEdition = true;
    return;
  }
  book.originalLanguage ??= language;
  const english = record.englishEdition;
  if (english?.status === "confirmed") {
    book.hasEnglishEdition = true;
    book.englishEdition ??= {
      ...(english.title ? { title: english.title } : {}),
      ...(english.year ? { year: english.year } : {}),
      ...(english.publisher ? { publisher: english.publisher } : {}),
      ...(english.isbn13 ? { isbn13: english.isbn13 } : {}),
    };
  } else {
    book.hasEnglishEdition ??= false;
  }
}

function mergeBookTypeFields(book: Book, incoming?: BookType) {
  if (!incoming) return;
  const merged = new Set<BookType>(effectiveBookTypes(book));
  merged.add(incoming);
  if (!book.bookType) book.bookType = incoming;
  if (merged.size > 1 || book.bookType !== "nonfiction") {
    book.bookTypes = [...merged];
  }
}

function displayAwardName(record: RawAwardRecord) {
  const category = displayCategoryName(record.categoryName);
  if (/^pulitzer prize$/i.test(record.awardName)) return `Pulitzer Prize in ${category}`;
  if (/^national book awards$/i.test(record.awardName)) return `National Book Award for ${category}`;
  if (/^national book critics circle awards$/i.test(record.awardName)) return `National Book Critics Circle Award for ${category}`;
  if (/^los angeles times book prize$/i.test(record.awardName)) return `Los Angeles Times Book Prize for ${category}`;
  if (/^prose awards$/i.test(record.awardName)) return `PROSE Award for ${category}`;
  return category && !record.awardName.toLowerCase().includes(category.toLowerCase()) ? `${record.awardName}: ${category}` : record.awardName;
}

function displayCategoryName(input: string) {
  return clean(input).replace(/\b(nonfiction|reference|biography)\b/gi, (match) => {
    if (/^and$/i.test(match)) return "and";
    return match.slice(0, 1).toUpperCase() + match.slice(1).toLowerCase();
  });
}

function shortAwardName(record: RawAwardRecord) {
  if (/^pulitzer prize$/i.test(record.awardName)) return `Pulitzer ${record.categoryName}`;
  if (/^national book awards$/i.test(record.awardName)) return `NBA ${record.categoryName}`;
  if (/^national book critics circle awards$/i.test(record.awardName)) return `NBCC ${record.categoryName}`;
  return undefined;
}

function organizationForRawAward(record: RawAwardRecord) {
  if (/^pulitzer prize$/i.test(record.awardName)) return "Columbia University";
  if (/^national book awards$/i.test(record.awardName)) return "National Book Foundation";
  if (/^national book critics circle awards$/i.test(record.awardName)) return "National Book Critics Circle";
  return undefined;
}

function sourceIdForRawRecord(record: RawAwardRecord) {
  return `source-award-record-${slugify(`${record.categoryId}-${record.sourceLabel || record.sourceUrl}`)}`;
}

function mapRawSourceConfidence(confidence: RawAwardRecordSourceConfidence): SourceRef["confidence"] {
  if (confidence === "official") return "official";
  if (confidence === "manual") return "manual";
  if (confidence === "secondary") return "secondary";
  return "unknown";
}

async function buildTitleResolver(manifest: ManifestEntry[], prizeRegistry: PrizeRegistryFileEntry[]) {
  const candidates: TitleCandidate[] = [];
  const distinctPairs = await readDistinctPairKeys();

  for (const source of manifest) {
    if (source.type !== "xlsx") continue;
    const workbook = XLSX.readFile(path.join(sourcesDir, source.file));
    const appearanceRows = XLSX.utils.sheet_to_json<RawAppearanceRow>(
      workbook.Sheets[source.appearancesSheet ?? "Raw appearances"] ?? {},
      { defval: "" },
    );
    for (const row of appearanceRows) {
      const title = clean(row.Title);
      const authorText = clean(row.Author);
      if (!title || !authorText) continue;
      candidates.push({
        title,
        authors: splitPeople(authorText).map((author) => author.name),
        bookType: "nonfiction",
      });
    }
  }

  try {
    const files = (await fs.readdir(rawAwardRecordsDir)).filter((file) => file.endsWith(".json") && file !== "import-report.json").sort();
    for (const file of files) {
      const parsed = JSON.parse(await fs.readFile(path.join(rawAwardRecordsDir, file), "utf8")) as { records?: RawAwardRecord[] };
      for (const record of parsed.records ?? []) {
        const title = clean(record.title);
        const authors = record.authors.map(clean).filter(Boolean);
        if (!title || isInvalidRawBookTitle(title) || !authors.length) continue;
        const registryPrize = findPrizeRegistryEntry(prizeRegistry, record.awardId);
        const registryCategory = findPrizeRegistryCategory(prizeRegistry, record.awardId, record.categoryId);
        const bookType = record.bookType ?? registryCategory?.bookType ?? registryPrize?.bookType;
        candidates.push({ title, authors, bookType });
      }
    }
  } catch {
    // Raw award records are optional while bootstrapping a new installation.
  }

  return buildCanonicalTitleResolver(candidates, { distinctPairs });
}

async function readDistinctPairKeys(): Promise<Set<string>> {
  try {
    const parsed = JSON.parse(
      await fs.readFile(path.join(sourcesDir, "book-distinct-pairs.json"), "utf8"),
    ) as { pairs?: Array<{ bookIds: [string, string] }> };
    return new Set((parsed.pairs ?? []).map((pair) => distinctPairKey(...pair.bookIds)));
  } catch {
    return new Set();
  }
}

async function main() {
  const manifestPath = path.join(sourcesDir, "manifest.json");
  const manifest = JSON.parse(await fs.readFile(manifestPath, "utf8")) as ManifestEntry[];
  const subjectDefinitions = await readSubjectDefinitions();
  const topicDefinitions = await readTopicDefinitions();
  const libraryClassDefinitions = await readLibraryClassDefinitions();
  const subjectMapRules = await readSubjectMapRules(subjectDefinitions);
  const curation = await readCuration();
  const enrichment = await readEnrichment();
  const wikipediaEvidence = await readWikipediaEvidence();
  const bookAliases = await readBookAliases();
  const generatedTopics = await readGeneratedTopics();
  const generatedSubjects = await readGeneratedSubjects();
  const prizeRegistry = await readPrizeRegistry();
  const curatedBookSubjectIds = new Set(
    Object.entries(curation.books ?? {})
      .filter(([, patch]) => Array.isArray(patch.subjects))
      .map(([id]) => id),
  );
  const curatedBookTopicIds = new Set(
    Object.entries(curation.books ?? {})
      .filter(([, patch]) => Array.isArray(patch.topics) || patch.primaryTopic)
      .map(([id]) => id),
  );
  const curatedBookPublicationYearIds = new Set(
    Object.entries(curation.books ?? {})
      .filter(([, patch]) => typeof patch.publicationYear === "number")
      .map(([id]) => id),
  );
  const generatedAt = new Date().toISOString();
  const titleResolver = await buildTitleResolver(manifest, prizeRegistry);

  const books = new Map<string, Book>();
  const awards = new Map<string, Award>();
  const editions = new Map<string, AwardEdition>();
  const appearances = new Map<string, AwardAppearance>();
  const imprints = new Map<string, Imprint>();
  const publishers = new Map<string, Publisher>();
  const sources = new Map<string, SourceRef>();

  for (const source of manifest) {
    if (source.type !== "xlsx") continue;

    const workbook = XLSX.readFile(path.join(sourcesDir, source.file));
    const sourceRows = XLSX.utils.sheet_to_json<Record<string, string>>(workbook.Sheets[source.sourceSheet ?? "Sources"] ?? {});
    const appearanceRows = XLSX.utils.sheet_to_json<RawAppearanceRow>(
      workbook.Sheets[source.appearancesSheet ?? "Raw appearances"] ?? {},
      { defval: "" },
    );

    const manifestSourceId = `source-${source.id}`;
    sources.set(manifestSourceId, {
      id: manifestSourceId,
      label: source.label,
      url: "",
      accessedAt: generatedAt,
      confidence: "manual",
      note: source.notes,
    });

    for (const [index, row] of sourceRows.entries()) {
      const url = clean(row.URL);
      if (!url) continue;
      const id = `source-${source.id}-${index + 1}`;
      sources.set(id, {
        id,
        label: clean(row.Source) || source.label,
        url,
        accessedAt: generatedAt,
        confidence: "official",
      });
    }
    const seedAwardSourceIds = seedAwardSourceIdsByAward(source.id, sourceRows);

    for (const row of appearanceRows) {
      const authorText = clean(row.Author);
      const title = titleResolver.resolve(row.Title ?? "", splitPeople(authorText).map((author) => author.name));
      const year = Number(row.Year);
      const awardName = clean(row.Award);
      const originalStatus = clean(row.Status);
      const imprintName = clean(row.Imprint);
      if (!title || !authorText || !year || !awardName) continue;

      const authorPeople = splitPeople(authorText);
      const bookSlug = slugify(`${title}-${authorText}`);
      const bookId = `book-${bookSlug}`;
      const awardSlug = slugify(awardName);
      const awardId = `award-${awardSlug}`;
      const editionId = `edition-${awardSlug}-${year}`;
      const imprintId = imprintName ? `imprint-${slugify(imprintName)}` : undefined;
      const sourceIds = [
        manifestSourceId,
        ...seedAwardSourceIds(awardName, clean(row["Award short"])),
      ];

      if (imprintId && !imprints.has(imprintId)) {
        imprints.set(imprintId, {
          id: imprintId,
          name: imprintName,
          sourceIds,
        });
      }

      if (!books.has(bookId)) {
        const subjects = inferSubjects(awardName, title);
        books.set(bookId, {
          id: bookId,
          slug: bookSlug,
          title,
          authors: authorPeople,
          publicationYear: year,
          imprintId,
          isbn13: [],
          subjects,
          topics: [],
          centralFigures: [],
          links: {
            amazon: `https://www.amazon.com/s?k=${encodeURIComponent(`${title} ${authorText}`)}`,
            bookshop: `https://bookshop.org/search?keywords=${encodeURIComponent(`${title} ${authorText}`)}`,
            indiebound: `https://www.indiebound.org/search/book?keys=${encodeURIComponent(`${title} ${authorText}`)}`,
            worldcat: `https://search.worldcat.org/search?q=${encodeURIComponent(`${title} ${authorText}`)}`,
          },
          sourceIds,
        });
      } else {
        const book = books.get(bookId)!;
        if (!book.imprintId && imprintId) book.imprintId = imprintId;
        book.subjects = [...new Set([...book.subjects, ...inferSubjects(awardName, title)])];
      }

      if (!awards.has(awardId)) {
        const subjectAreas = inferSubjects(awardName, "").filter((subject) => subject !== "Nonfiction");
        awards.set(awardId, {
          id: awardId,
          slug: awardSlug,
          name: awardName,
          shortName: clean(row["Award short"]) || undefined,
          subjectAreas: subjectAreas.length ? subjectAreas : ["Nonfiction"],
          links: {},
          sourceIds,
        });
      }

      if (!editions.has(editionId)) {
        editions.set(editionId, {
          id: editionId,
          awardId,
          year,
          sourceIds,
        });
      }

      const normalized = normalizeStatus(originalStatus);
      const appearanceId = `appearance-${bookSlug}-${awardSlug}-${year}-${slugify(originalStatus || "listed")}`;
      appearances.set(appearanceId, {
        id: appearanceId,
        bookId,
        awardId,
        awardEditionId: editionId,
        year,
        status: normalized.status,
        originalStatus,
        statusRank: normalized.rank,
        isTie: normalized.isTie,
        sourceIds,
      });
    }
  }

  await importRawAwardRecords({ books, awards, editions, appearances, imprints, publishers, sources, generatedAt, titleResolver, prizeRegistry });

  applySourcePatches(sources, enrichment.sources);
  applyBookCuration(books, enrichment.books, titleResolver, { allowCreate: false });
  applyCuration(awards, enrichment.awards);
  applyCuration(imprints, enrichment.imprints);
  applyCuration(publishers, enrichment.publishers);
  applySourcePatches(sources, curation.sources);
  applyBookCuration(books, curation.books, titleResolver);
  applyCuration(awards, curation.awards);
  applyCuration(imprints, curation.imprints);
  applyCuration(publishers, curation.publishers);
  applyBookAliases(books, appearances, bookAliases);
  if (process.env.DEBUG_AWARD_MERGE === "1") console.log(`Awards before program metadata: ${awards.size}`);
  applyAwardProgramMetadata(awards, prizeRegistry);
  if (process.env.DEBUG_AWARD_MERGE === "1") console.log(`Awards before duplicate merge: ${awards.size}; appearances: ${appearances.size}`);
  mergeDuplicateAwardCategories(awards, editions, appearances);
  if (process.env.DEBUG_AWARD_MERGE === "1") console.log(`Awards after duplicate merge: ${awards.size}; appearances: ${appearances.size}`);

  for (const book of books.values()) {
    const imprint = book.imprintId ? imprints.get(book.imprintId) : undefined;
    if (imprint?.publisherId) {
      book.publisherId = imprint.publisherId;
    }
    book.summary = cleanCatalogSummary(book.summary);
    book.displaySummary = cleanDisplaySummary(book.summary);
  }

  const { report: subjectClassificationReport, classifications: subjectClassifications } = classifyBooksBySubject({
    books,
    awards,
    appearances,
    subjectDefinitions,
    curatedBookSubjectIds,
  });
  const { report: topicClassificationReport, classifications: topicClassifications } = classifyBooksByTopic({
    books,
    topicDefinitions,
    generatedTopics,
    curatedBookTopicIds,
  });
  const subjectEvidenceReport = applySubjectEvidenceDecisions({
    books,
    awards,
    appearances,
    subjectDefinitions,
    curatedBookSubjectIds,
    topicClassifications,
    subjectClassifications,
    subjectMapRules,
    generatedSubjects,
  });
  const subjectReviewReport = buildSubjectReviewReport(books);
  const suspiciousSubjectTopicReport = buildSuspiciousSubjectTopicReport(books);
  const taxonomyValidationReport = validateTaxonomy({
    books,
    subjectDefinitions,
    topicDefinitions,
  });
  if (taxonomyValidationReport.totals.subjectErrors || taxonomyValidationReport.totals.topicErrors) {
    await Promise.all([publicDataDir, reportsDataDir].map((dir) => fs.mkdir(dir, { recursive: true })));
    await fs.writeFile(
      path.join(reportsDataDir, "taxonomy-validation-report.json"),
      `${JSON.stringify(taxonomyValidationReport, null, 2)}\n`,
    );
    throw new Error(
      `Taxonomy validation failed: ${taxonomyValidationReport.totals.subjectErrors} subject errors, ${taxonomyValidationReport.totals.topicErrors} topic errors.`,
    );
  }

  const stats = new Map<string, BookStats>();
  for (const book of books.values()) {
    stats.set(book.id, {
      bookId: book.id,
      wins: 0,
      lists: 0,
      score: 0,
      majorWins: 0,
      normalWins: 0,
      majorShortlists: 0,
      normalShortlists: 0,
      majorLonglists: 0,
      normalLonglists: 0,
      statuses: {
        winner: 0,
        co_winner: 0,
        finalist: 0,
        shortlist: 0,
        longlist: 0,
        honorable_mention: 0,
        commended: 0,
        notable: 0,
        unknown: 0,
      },
    });
  }

  const weightsByBookId = new Map<string, RecognitionItem[]>();
  for (const appearance of appearances.values()) {
    const stat = stats.get(appearance.bookId);
    if (!stat) continue;
    const award = awards.get(appearance.awardId);
    const isMajorAward = award?.awardType === "major_award";
    stat.lists += 1;
    stat.statuses[appearance.status] += 1;
    const weights = weightsByBookId.get(appearance.bookId) ?? [];
    weights.push({ prizeKey: award?.programId ?? appearance.awardId, weight: recognitionWeight(appearance.status, isMajorAward) });
    weightsByBookId.set(appearance.bookId, weights);
    if (appearance.status === "winner" || appearance.status === "co_winner") {
      stat.wins += 1;
      if (isMajorAward) stat.majorWins += 1;
      else stat.normalWins += 1;
    } else if (appearance.status === "finalist" || appearance.status === "shortlist") {
      if (isMajorAward) stat.majorShortlists += 1;
      else stat.normalShortlists += 1;
    } else if (appearance.status === "longlist") {
      if (isMajorAward) stat.majorLonglists += 1;
      else stat.normalLonglists += 1;
    }
  }
  for (const [bookId, weights] of weightsByBookId) {
    const stat = stats.get(bookId);
    if (stat) stat.score = recognitionScore(weights);
  }

  const subjectDefinitionsByName = new Map(subjectDefinitions.map((subject) => [subject.name, subject]));
  const subjectCounts = new Map<string, { ids: Set<string>; topBookId?: string; topScore: number }>();
  for (const book of books.values()) {
    for (const subject of book.subjects) {
      const current = subjectCounts.get(subject) ?? { ids: new Set<string>(), topScore: -1 };
      current.ids.add(book.id);
      const score = stats.get(book.id)?.score ?? 0;
      if (score > current.topScore) {
        current.topScore = score;
        current.topBookId = book.id;
      }
      subjectCounts.set(subject, current);
    }
  }

  const subjects: SubjectSummary[] = [...subjectCounts.entries()]
    .map(([name, value]) => ({
      id: `subject-${slugify(name)}`,
      slug: slugify(name),
      name,
      ...(subjectDefinitionsByName.get(name)?.bookType ? { bookType: subjectDefinitionsByName.get(name)?.bookType } : {}),
      description: subjectDefinitionsByName.get(name)?.description,
      sortOrder: subjectDefinitionsByName.get(name)?.sortOrder,
      fallback: subjectDefinitionsByName.get(name)?.fallback,
      bookCount: value.ids.size,
      topBookId: value.topBookId,
    }))
    .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || b.bookCount - a.bookCount || a.name.localeCompare(b.name));

  applyRelatedBookIds({
    books,
    appearances,
    stats,
  });
  applyTrustedWikipediaPageCounts(books, wikipediaEvidence);
  dropImplausiblePublicationYears(books, appearances, curatedBookPublicationYearIds);

  const awardPrograms = buildAwardPrograms(prizeRegistry, awards, appearances);
  applyAwardSubmissions(await readAwardSubmissions(), awards, awardPrograms);

  const publicData: PublicData = {
    generatedAt,
    books: [...books.values()].sort((a, b) => a.title.localeCompare(b.title)),
    awardPrograms,
    awards: [...awards.values()].sort((a, b) => a.name.localeCompare(b.name)),
    editions: [...editions.values()].sort((a, b) => b.year - a.year),
    appearances: [...appearances.values()].sort((a, b) => b.year - a.year || a.statusRank - b.statusRank),
    publishers: [...publishers.values()].sort((a, b) => a.name.localeCompare(b.name)),
    imprints: [...imprints.values()].sort((a, b) => a.name.localeCompare(b.name)),
    subjects,
    sources: [...sources.values()],
    stats: [...stats.values()].sort(compareBookStats),
    wikipediaEvidence: wikipediaEvidence
      .filter((item) => books.has(item.bookId) && isTrustedWikipediaBookEvidence(item))
      .sort((a, b) => a.pageTitle.localeCompare(b.pageTitle)),
  };
  const topicSummary = buildTopicSummary({
    generatedAt,
    books,
    awards,
    appearances,
    topicDefinitions,
  });

  await Promise.all([publicDataDir, reportsDataDir].map((dir) => fs.mkdir(dir, { recursive: true })));
  const libraryShelf = buildLibraryShelf(publicData, libraryClassDefinitions);
  const shelfNeighborhoodFor = createShelfNeighborhoodLookup(libraryShelf);
  await writePublicCatalogArtifacts({
    cacheDir: cacheDataDir,
    data: publicData,
    publicDir: publicDataDir,
    detailDir: staticBookDetailsDir,
    detailExtrasFor: (book) => ({
      authorPlatforms: authorPlatformLinksFor(book.authors),
      shelfNeighborhood: shelfNeighborhoodFor(book.id),
    }),
  });
  // Detail files used to live here; remove any left from older builds so they
  // are not served or traced into server functions.
  await fs.rm(path.join(publicDataDir, "book-details"), { recursive: true, force: true });
  await fs.writeFile(path.join(publicDataDir, "browse.json"), `${JSON.stringify(buildBrowseData(publicData))}\n`);
  // Served from the CDN and fetched only when someone clicks "Surprise me".
  await fs.writeFile(path.join(staticDataDir, "surprise-winners.json"), `${JSON.stringify(buildSurpriseWinners(publicData))}\n`);
  await fs.writeFile(path.join(publicDataDir, "library-shelf.json"), `${JSON.stringify(libraryShelf)}\n`);
  await fs.writeFile(
    path.join(reportsDataDir, "taxonomy-validation-report.json"),
    `${JSON.stringify(taxonomyValidationReport, null, 2)}\n`,
  );
  await Promise.all([
    writeRowQaArtifact({ filename: "subject-classification-report.json", generatedAt, reportsDir: reportsDataDir, rows: subjectClassificationReport }),
    writeRowQaArtifact({ filename: "topic-classification-report.json", generatedAt, reportsDir: reportsDataDir, rows: topicClassificationReport }),
    writeRowQaArtifact({ filename: "subject-evidence-report.json", generatedAt, reportsDir: reportsDataDir, rows: subjectEvidenceReport }),
    writeRowQaArtifact({ filename: "subject-review-report.json", generatedAt, reportsDir: reportsDataDir, rows: subjectReviewReport }),
    writeRowQaArtifact({ filename: "suspicious-subject-topic-report.json", generatedAt, reportsDir: reportsDataDir, rows: suspiciousSubjectTopicReport }),
    writeAggregateQaArtifact({
      filename: "topic-summary.json",
      generatedAt,
      reportsDir: reportsDataDir,
      report: topicSummary,
      rowCounts: {
        topics: topicSummary.topics.length,
        byYear: topicSummary.byYear.length,
        byAward: topicSummary.byAward.length,
        byAwardYear: topicSummary.byAwardYear.length,
      },
      summary: { topics: topicSummary.topics },
    }),
  ]);

  const appearanceSourceUrlGaps = publicData.appearances.filter(
    (appearance) => !hasAppearanceUrl(appearance, publicData.sources),
  );
  const warnings = {
    missingPublisherCount: publicData.books.filter((book) => !book.publisherId).length,
    missingImprintCount: publicData.books.filter((book) => !book.imprintId).length,
    missingSourceUrlsForAppearanceSources: appearanceSourceUrlGaps.length,
    appearanceSourceUrlGaps: summarizeAppearanceSourceUrlGaps(appearanceSourceUrlGaps, publicData.sources),
    appearancesWithoutSourceIds: publicData.appearances.filter((appearance) => !appearance.sourceIds.length).length,
    unknownStatusCount: publicData.appearances.filter((appearance) => appearance.status === "unknown").length,
  };
  await fs.writeFile(path.join(reportsDataDir, "import-report.json"), `${JSON.stringify(warnings, null, 2)}\n`);
  console.log(`Built ${publicData.books.length} books, ${publicData.appearances.length} appearances, ${publicData.awards.length} awards.`);
  console.log(`Warnings: ${JSON.stringify(warnings)}`);
}

function applyTrustedWikipediaPageCounts(books: Map<string, Book>, evidence: WikipediaBookEvidence[]) {
  for (const item of evidence) {
    const book = books.get(item.bookId);
    if (!book || book.pageCount || !isTrustedWikipediaBookEvidence(item)) continue;
    const pageCount = parseWikipediaPageCount(item.infobox?.pages);
    if (!pageCount) continue;
    book.pageCount = pageCount;
  }
}

function parseWikipediaPageCount(value: string | undefined) {
  if (!value) return undefined;
  const normalized = value.replace(/,/g, " ").replace(/\{\{[^}]+\}\}/g, " ");
  const values = [...normalized.matchAll(/\b(\d{2,4})\b/g)].map((match) => Number(match[1]));
  const pageCount = values.at(-1);
  return pageCount && pageCount >= 20 && pageCount <= 3000 ? pageCount : undefined;
}

function hasAppearanceUrl(appearance: AwardAppearance, sources: SourceRef[]) {
  if (appearance.sourceUrl) return true;
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  return appearance.sourceIds.some((sourceId) => Boolean(sourceById.get(sourceId)?.url));
}

function seedAwardSourceIdsByAward(sourceId: string, sourceRows: Record<string, string>[]) {
  const sourceIdsByKind = new Map<string, string>();
  for (const [index, row] of sourceRows.entries()) {
    const label = clean(row.Source).toLowerCase();
    const url = clean(row.URL);
    if (!url) continue;
    const id = `source-${sourceId}-${index + 1}`;
    if (label.includes("national book foundation")) sourceIdsByKind.set("nba", id);
    if (label.includes("pulitzer")) sourceIdsByKind.set("pulitzer", id);
    if (label.includes("national book critics circle")) sourceIdsByKind.set("nbcc", id);
    if (label.includes("cundill")) sourceIdsByKind.set("cundill", id);
    if (label.includes("bancroft")) sourceIdsByKind.set("bancroft", id);
    if (label.includes("lukas")) sourceIdsByKind.set("mark-lynton", id);
    if (label.includes("los angeles times")) sourceIdsByKind.set("lat", id);
    if (label.includes("galbraith")) sourceIdsByKind.set("galbraith", id);
    if (label.includes("kirkus")) sourceIdsByKind.set("kirkus", id);
    if (label.includes("carnegie")) sourceIdsByKind.set("carnegie", id);
  }

  return (awardName: string, awardShort: string) => {
    const normalized = `${awardName} ${awardShort}`.toLowerCase();
    const keys = [
      normalized.includes("national book award") || normalized.includes("nba") ? "nba" : "",
      normalized.includes("pulitzer") ? "pulitzer" : "",
      normalized.includes("national book critics circle") || normalized.includes("nbcc") ? "nbcc" : "",
      normalized.includes("cundill") ? "cundill" : "",
      normalized.includes("bancroft") ? "bancroft" : "",
      normalized.includes("mark lynton") ? "mark-lynton" : "",
      normalized.includes("los angeles times") || normalized.includes("lat ") ? "lat" : "",
      normalized.includes("galbraith") ? "galbraith" : "",
      normalized.includes("kirkus") ? "kirkus" : "",
      normalized.includes("carnegie") ? "carnegie" : "",
    ].filter(Boolean);
    return [...new Set(keys.map((key) => sourceIdsByKind.get(key)).filter((id): id is string => Boolean(id)))];
  };
}

function summarizeAppearanceSourceUrlGaps(appearances: AwardAppearance[], sources: SourceRef[]) {
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  const counts = new Map<string, number>();
  for (const appearance of appearances) {
    const sourceIds = appearance.sourceIds.length ? appearance.sourceIds : ["missing-source-id"];
    for (const sourceId of sourceIds) counts.set(sourceId, (counts.get(sourceId) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([sourceId, count]) => ({
      sourceId,
      count,
      label: sourceById.get(sourceId)?.label,
      confidence: sourceById.get(sourceId)?.confidence,
      note: sourceById.get(sourceId)?.note,
    }))
    .sort((a, b) => b.count - a.count || a.sourceId.localeCompare(b.sourceId));
}

function dropImplausiblePublicationYears(
  books: Map<string, Book>,
  appearances: Map<string, AwardAppearance>,
  curatedBookPublicationYearIds: Set<string>,
) {
  const firstRecognitionYearByBookId = new Map<string, number>();
  for (const appearance of appearances.values()) {
    const previous = firstRecognitionYearByBookId.get(appearance.bookId);
    if (!previous || appearance.year < previous) firstRecognitionYearByBookId.set(appearance.bookId, appearance.year);
  }
  for (const book of books.values()) {
    if (curatedBookPublicationYearIds.has(book.id)) continue;
    const firstRecognitionYear = firstRecognitionYearByBookId.get(book.id);
    if (isGrosslyImplausiblePublicationYear(book.publicationYear, firstRecognitionYear)) {
      delete book.publicationYear;
    }
  }
}

function applyRelatedBookIds({
  books,
  appearances,
  stats,
}: {
  books: Map<string, Book>;
  appearances: Map<string, AwardAppearance>;
  stats: Map<string, BookStats>;
}) {
  const booksBySubject = new Map<string, Set<string>>();
  const booksByTopic = new Map<string, Set<string>>();
  const booksByAward = new Map<string, Set<string>>();
  const booksByImprint = new Map<string, Set<string>>();
  const awardsByBook = new Map<string, Set<string>>();

  for (const book of books.values()) {
    for (const subject of book.subjects) addToSetMap(booksBySubject, subject, book.id);
    for (const topic of book.topics) addToSetMap(booksByTopic, topic, book.id);
    if (book.imprintId) addToSetMap(booksByImprint, book.imprintId, book.id);
  }

  for (const appearance of appearances.values()) {
    addToSetMap(booksByAward, appearance.awardId, appearance.bookId);
    addToSetMap(awardsByBook, appearance.bookId, appearance.awardId);
  }

  for (const book of books.values()) {
    const scores = new Map<string, number>();

    for (const topic of book.topics) {
      addRelatedScores(scores, booksByTopic.get(topic), book.id, topic === book.primaryTopic ? 12 : 4);
    }
    for (const subject of book.subjects) {
      addRelatedScores(scores, booksBySubject.get(subject), book.id, subject === book.primarySubject ? 4 : 2);
    }
    for (const awardId of awardsByBook.get(book.id) ?? []) {
      addRelatedScores(scores, booksByAward.get(awardId), book.id, 2);
    }
    if (book.imprintId) {
      addRelatedScores(scores, booksByImprint.get(book.imprintId), book.id, 1);
    }

    book.relatedBookIds = [...scores.entries()]
      .map(([bookId, score]) => ({
        bookId,
        score: score + (stats.get(bookId)?.score ?? 0) / 50,
      }))
      .filter((item) => item.score >= 4)
      .sort((a, b) => {
        const bookA = books.get(a.bookId);
        const bookB = books.get(b.bookId);
        return b.score - a.score || (bookA?.title ?? "").localeCompare(bookB?.title ?? "");
      })
      .slice(0, 12)
      .map((item) => item.bookId);
  }
}

function addToSetMap(map: Map<string, Set<string>>, key: string, value: string) {
  const current = map.get(key) ?? new Set<string>();
  current.add(value);
  map.set(key, current);
}

function addRelatedScores(scores: Map<string, number>, candidates: Set<string> | undefined, currentBookId: string, weight: number) {
  if (!candidates) return;
  for (const candidateId of candidates) {
    if (candidateId === currentBookId) continue;
    scores.set(candidateId, (scores.get(candidateId) ?? 0) + weight);
  }
}

async function readGeneratedTopics(): Promise<GeneratedTopicsFile> {
  try {
    return JSON.parse(await fs.readFile(path.join(sourcesDir, "enrichment", "topics.generated.json"), "utf8")) as GeneratedTopicsFile;
  } catch {
    return { books: {} };
  }
}

async function readGeneratedSubjects(): Promise<GeneratedSubjectsFile> {
  try {
    return JSON.parse(await fs.readFile(path.join(sourcesDir, "enrichment", "subjects.generated.json"), "utf8")) as GeneratedSubjectsFile;
  } catch {
    return { books: {} };
  }
}

async function readWikipediaEvidence(): Promise<WikipediaBookEvidence[]> {
  try {
    const parsed = JSON.parse(await fs.readFile(path.join(sourcesDir, "enrichment", "wikipedia.generated.json"), "utf8")) as WikipediaGeneratedFile;
    return Object.values(parsed.wikipediaEvidence ?? {});
  } catch {
    return [];
  }
}

async function readBookAliases(): Promise<BookAliasFile> {
  try {
    return JSON.parse(await fs.readFile(path.join(sourcesDir, "book-aliases.json"), "utf8")) as BookAliasFile;
  } catch {
    return { aliases: [] };
  }
}

async function readPrizeRegistry(): Promise<PrizeRegistryFileEntry[]> {
  try {
    return JSON.parse(await fs.readFile(path.join(sourcesDir, "prizes.json"), "utf8")) as PrizeRegistryFileEntry[];
  } catch {
    return [];
  }
}

function applyBookCuration(
  books: Map<string, Book>,
  patches: Record<string, Partial<Book>> | undefined,
  titleResolver: CanonicalTitleResolver,
  options: { allowCreate?: boolean } = {},
) {
  if (!patches) return;
  const allowCreate = options.allowCreate ?? true;
  for (const [id, patch] of Object.entries(patches)) {
    const targetId = titleResolver.resolveBookId(id);
    const current = books.get(targetId);
    if (!current) {
      if (!allowCreate) continue;
      books.set(targetId, normalizeBookPatch(targetId, patch));
      continue;
    }
    books.set(targetId, removeNullFields(mergeObject(current, patch), patch));
  }
}

function normalizeBookPatch(id: string, patch: Partial<Book>): Book {
  return {
    slug: id.replace(/^book-/, ""),
    title: "",
    authors: [],
    isbn13: [],
    subjects: [],
    topics: [],
    centralFigures: [],
    links: {},
    sourceIds: [],
    ...patch,
    id,
  } as Book;
}

function applyBookAliases(books: Map<string, Book>, appearances: Map<string, AwardAppearance>, aliasFile: BookAliasFile) {
  const aliasMap = new Map<string, string>();
  for (const group of aliasFile.aliases ?? []) {
    for (const duplicateId of group.duplicateBookIds) {
      if (duplicateId !== group.canonicalBookId) aliasMap.set(duplicateId, group.canonicalBookId);
    }
  }
  const resolveAlias = (id: string): string => {
    const seen = new Set<string>();
    let current = id;
    while (aliasMap.has(current) && !seen.has(current)) {
      seen.add(current);
      current = aliasMap.get(current)!;
    }
    return current;
  };

  for (const [duplicateId] of aliasMap) {
    const canonicalId = resolveAlias(duplicateId);
    if (duplicateId === canonicalId) continue;
    const duplicate = books.get(duplicateId);
    if (!duplicate) continue;
    const canonical = books.get(canonicalId);
    if (!canonical) {
      books.set(canonicalId, { ...duplicate, id: canonicalId, slug: canonicalId.replace(/^book-/, "") });
    } else {
      books.set(canonicalId, mergeBooks(canonical, duplicate));
    }
    books.delete(duplicateId);
  }

  for (const appearance of appearances.values()) {
    appearance.bookId = resolveAlias(appearance.bookId);
  }
}

function mergeBooks(canonical: Book, duplicate: Book): Book {
  const mergedBookTypes = [...new Set([...effectiveBookTypes(canonical), ...effectiveBookTypes(duplicate)])];
  const bookType = canonical.bookType ?? duplicate.bookType;
  return {
    ...canonical,
    ...(bookType ? { bookType } : {}),
    ...(mergedBookTypes.length > 1 || (bookType && bookType !== "nonfiction") ? { bookTypes: mergedBookTypes } : {}),
    publicationYear: canonical.publicationYear ?? duplicate.publicationYear,
    publisherId: canonical.publisherId ?? duplicate.publisherId,
    imprintId: canonical.imprintId ?? duplicate.imprintId,
    pageCount: canonical.pageCount ?? duplicate.pageCount,
    summary: canonical.summary ?? duplicate.summary,
    displaySummary: canonical.displaySummary ?? duplicate.displaySummary,
    thumbnailUrl: canonical.thumbnailUrl ?? duplicate.thumbnailUrl,
    isbn13: [...new Set([...canonical.isbn13, ...duplicate.isbn13])],
    subjects: [...new Set([...canonical.subjects, ...duplicate.subjects])],
    topics: [...new Set([...canonical.topics, ...duplicate.topics])],
    centralFigures: [...new Set([...canonical.centralFigures, ...duplicate.centralFigures])],
    experimentalSemanticProfile: canonical.experimentalSemanticProfile ?? duplicate.experimentalSemanticProfile,
    subjectCategories: mergeSubjectCategoryArrays(canonical.subjectCategories, duplicate.subjectCategories),
    links: { ...duplicate.links, ...canonical.links },
    sourceIds: [...new Set([...canonical.sourceIds, ...duplicate.sourceIds])],
  };
}

function mergeSubjectCategoryArrays(a: Book["subjectCategories"], b: Book["subjectCategories"]) {
  const categories = [...(a ?? []), ...(b ?? [])];
  const seen = new Set<string>();
  return categories.filter((category) => {
    const key = `${category.source}\0${category.scheme ?? ""}\0${category.label.toLowerCase()}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
