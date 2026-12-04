import { isReadableInEnglish } from "@/lib/book-language";
import { effectiveBookType, matchesBookTypeFilter } from "@/lib/book-type";
import type { Award, AwardAppearance, AwardProgram, Book, BookStats, PublicData, SubjectSummary } from "../../lib/types";
import type { BrowseAwardRow, BrowseBookHeadline, BrowseBookRecognitionStats, BrowseData, BrowseFilterKey, BrowseSubjectRow, RecentWinner, SurpriseWinners } from "../../lib/browse-types";
import { HISTORY_SUBJECT, HISTORY_SUBJECTS, rollupSubjectName, rollupSubjectSlug } from "../../lib/subject-rollup";
import { recognitionScore, recognitionWeight, type RecognitionItem } from "../../lib/recognition-score";
import { PROGRAM_PUBLIC_DESCRIPTIONS } from "./award-descriptions";

type TypeFilter = "all" | "fiction" | "nonfiction";
type RegionFilter = "us" | "international" | "all";
const regionFilters = ["us", "international", "all"] as const satisfies readonly RegionFilter[];

const filterKeys = [
  "us:all",
  "us:fiction",
  "us:nonfiction",
  "international:all",
  "international:fiction",
  "international:nonfiction",
  "all:all",
  "all:fiction",
  "all:nonfiction",
] as BrowseFilterKey[];

export function buildBrowseData(data: PublicData): BrowseData {
  const booksById = new Map(data.books.map((book) => [book.id, book]));
  const statsByBookId = new Map(data.stats.map((stat) => [stat.bookId, stat]));
  const awardsById = new Map(data.awards.map((award) => [award.id, award]));
  const programsById = new Map((data.awardPrograms ?? []).map((program) => [program.id, program]));
  const appearancesByAwardId = groupBy(data.appearances, (appearance) => appearance.awardId);
  const appearancesByBookId = groupBy(data.appearances, (appearance) => appearance.bookId);
  const awardRows = buildAwardRows(data, appearancesByAwardId);

  return {
    generatedAt: data.generatedAt,
    stats: {
      books: data.books.length,
      appearances: data.appearances.length,
      programs: data.awardPrograms.length,
      prizes: data.awards.length,
      imprints: data.imprints.length,
    },
    books: data.books.map((book) => {
      const stats = statsByBookId.get(book.id);
      const bookAppearances = appearancesByBookId.get(book.id) ?? [];
      const years = bookAppearances.map((appearance) => appearance.year);
      const recognitionByRegion = buildBookRecognitionByRegion(bookAppearances, awardsById, programsById);
      return {
        id: book.id,
        slug: book.slug,
        title: book.title,
        author: book.authors.map((author) => author.name).join(", "),
        authors: book.authors.map((author) => ({
          id: author.id,
          name: author.name,
          slug: author.id.replace(/^person-/, ""),
        })),
        ...(book.bookType ? { bookType: book.bookType } : {}),
        ...(book.bookTypes?.length ? { bookTypes: book.bookTypes } : {}),
        publicationYear: book.publicationYear,
        firstRecognitionYear: years.length ? Math.min(...years) : undefined,
        publisherId: book.publisherId,
        publisher: data.publishers.find((publisher) => publisher.id === book.publisherId)?.name,
        imprintId: book.imprintId,
        imprint: data.imprints.find((imprint) => imprint.id === book.imprintId)?.name,
        thumbnailUrl: book.thumbnailUrl,
        primarySubject: book.primarySubject,
        subjects: book.subjects,
        primaryTopic: book.primaryTopic,
        topics: book.topics,
        awardIds: [...new Set(bookAppearances.map((appearance) => appearance.awardId))],
        wins: stats?.wins ?? 0,
        lists: stats?.lists ?? 0,
        score: stats?.score ?? 0,
        majorWins: stats?.majorWins ?? 0,
        majorShortlists: stats?.majorShortlists ?? 0,
        normalShortlists: stats?.normalShortlists ?? 0,
        majorLonglists: stats?.majorLonglists ?? 0,
        normalLonglists: stats?.normalLonglists ?? 0,
        hasIsbn: book.isbn13.length > 0,
        ...(book.libraryShelf?.completeness === "full_call_number"
          ? { hasLibraryShelfPlacement: true }
          : {}),
        hasPageCount: Boolean(book.pageCount),
        hasCover: Boolean(book.thumbnailUrl),
        hasSummary: Boolean(book.summary || book.displaySummary),
        hasPublisher: Boolean(book.publisherId),
        ...(book.originalLanguage ? { originalLanguage: book.originalLanguage } : {}),
        readableInEnglish: isReadableInEnglish(book),
        ...(book.englishEdition?.title ? { englishTitle: book.englishEdition.title } : {}),
        searchText: bookSearchText(book, data, awardsById),
        recognitionByRegion,
      };
    }),
    home: Object.fromEntries(filterKeys.map((key) => [key, buildHomeFilterData(key, data, awardsById, programsById, awardRows, booksById, appearancesByAwardId)])) as BrowseData["home"],
    awards: awardRows,
    subjects: Object.fromEntries(filterKeys.map((key) => [key, buildSubjectRows(key, data, booksById, statsByBookId, awardsById, programsById)])) as BrowseData["subjects"],
  };
}

function buildBookRecognitionByRegion(
  appearances: AwardAppearance[],
  awardsById: Map<string, Award>,
  programsById: Map<string, AwardProgram>,
): Record<RegionFilter, BrowseBookRecognitionStats> {
  const byRegion = Object.fromEntries(
    regionFilters.map((region) => [region, buildBookRecognitionStats(appearances, awardsById, programsById, region)]),
  ) as Record<RegionFilter, BrowseBookRecognitionStats>;
  // Store a regional headline only when it differs from the overall one; null means the region has none.
  const overall = byRegion.all.headline;
  for (const region of ["us", "international"] as const) {
    const regional = byRegion[region].headline;
    if (regional && overall && JSON.stringify(regional) === JSON.stringify(overall)) delete byRegion[region].headline;
    else if (!regional && overall) byRegion[region].headline = null;
  }
  return byRegion;
}

function buildBookRecognitionStats(
  appearances: AwardAppearance[],
  awardsById: Map<string, Award>,
  programsById: Map<string, AwardProgram>,
  region: RegionFilter,
): BrowseBookRecognitionStats {
  const matched = appearances.filter((appearance) => {
    const award = awardsById.get(appearance.awardId);
    return Boolean(award && matchesAward(award, region, "all", programsById));
  });
  const stats: BrowseBookRecognitionStats = {
    awardIds: [...new Set(matched.map((appearance) => appearance.awardId))],
    lists: 0,
    majorLonglists: 0,
    majorShortlists: 0,
    majorWins: 0,
    normalLonglists: 0,
    normalShortlists: 0,
    score: 0,
    wins: 0,
  };
  const years = matched.map((appearance) => appearance.year);
  if (years.length) stats.firstRecognitionYear = Math.min(...years);
  const headline = bookHeadline(matched, awardsById, programsById);
  if (headline) stats.headline = headline;
  const weights: RecognitionItem[] = [];
  for (const appearance of matched) {
    const award = awardsById.get(appearance.awardId);
    const isMajorAward = award?.awardType === "major_award";
    stats.lists += 1;
    weights.push({ prizeKey: award?.programId ?? appearance.awardId, weight: recognitionWeight(appearance.status, isMajorAward) });
    if (appearance.status === "winner" || appearance.status === "co_winner") {
      stats.wins += 1;
      if (isMajorAward) stats.majorWins += 1;
    } else if (appearance.status === "finalist" || appearance.status === "shortlist") {
      if (isMajorAward) stats.majorShortlists += 1;
      else stats.normalShortlists += 1;
    } else if (appearance.status === "longlist") {
      if (isMajorAward) stats.majorLonglists += 1;
      else stats.normalLonglists += 1;
    }
  }
  stats.score = recognitionScore(weights);
  return stats;
}

function buildHomeFilterData(
  key: BrowseFilterKey,
  data: PublicData,
  awardsById: Map<string, Award>,
  programsById: Map<string, AwardProgram>,
  awardRows: BrowseAwardRow[],
  booksById: Map<string, Book>,
  appearancesByAwardId: Map<string, AwardAppearance[]>,
) {
  const [region, type] = key.split(":") as [RegionFilter, TypeFilter];
  const awards = data.awards.filter((award) => matchesAward(award, region, type, programsById));
  const awardIds = new Set(awards.map((award) => award.id));
  const appearances = data.appearances.filter((appearance) => awardIds.has(appearance.awardId));
  const bookIds = new Set(appearances.map((appearance) => appearance.bookId));
  const bookIdsByAwardId = new Map<string, string[]>();
  for (const appearance of appearances) {
    const ids = bookIdsByAwardId.get(appearance.awardId) ?? [];
    ids.push(appearance.bookId);
    bookIdsByAwardId.set(appearance.awardId, ids);
  }
  const subjectCounts = new Map<string, number>();
  for (const book of data.books) {
    if (!bookIds.has(book.id)) continue;
    for (const subject of new Set(book.subjects.map(rollupSubjectName))) {
      subjectCounts.set(subject, (subjectCounts.get(subject) ?? 0) + 1);
    }
  }

  return {
    subjects: browseSubjectDefinitions(data.subjects)
      .map((subject) => ({ id: subject.id, slug: subject.slug, name: subject.name, count: subjectCounts.get(subject.name) ?? 0 }))
      .filter((subject) => subject.count > 0)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    awards: awardRows
      .filter((award) => matchesAwardRow(award, region, type))
      .map((award) => ({
        id: award.id,
        slug: award.slug,
        name: award.name,
        // Distinct books, so a book listed in two categories of one prize counts once.
        count: new Set(award.awardIds.flatMap((awardId) => bookIdsByAwardId.get(awardId) ?? [])).size,
      }))
      .filter((award) => award.count > 0)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
    recentWinners: buildRecentWinners(appearances, awardsById, booksById, appearancesByAwardId),
  };
}

const RECENT_WINNER_LIMIT = 24;
const RECENT_WINNER_MINIMUM = 8;

function isWin(appearance: AwardAppearance) {
  return appearance.status === "winner" || appearance.status === "co_winner";
}

/**
 * Winners from the latest year with any winners. Major prizes come first, then
 * prizes with longer histories in the index, which stands in for how well known
 * they are. If the latest year has only a few winners (early in the year), the
 * year before fills the shelf.
 */
export function buildRecentWinners(
  appearances: AwardAppearance[],
  awardsById: Map<string, Award>,
  booksById: Map<string, Book>,
  appearancesByAwardId: Map<string, AwardAppearance[]>,
): RecentWinner[] {
  const prizeSize = (awardId: string) => appearancesByAwardId.get(awardId)?.length ?? 0;
  const wins = appearances.filter((appearance) => isWin(appearance) && booksById.has(appearance.bookId));
  if (!wins.length) return [];
  const latestYear = Math.max(...wins.map((appearance) => appearance.year));
  const latest = wins.filter((appearance) => appearance.year === latestYear);
  const pool = latest.length >= RECENT_WINNER_MINIMUM
    ? latest
    : wins.filter((appearance) => appearance.year >= latestYear - 1);
  const rows = pool
    .map((appearance) => ({ appearance, award: awardsById.get(appearance.awardId) }))
    .filter((row): row is { appearance: AwardAppearance; award: Award } => Boolean(row.award))
    .sort((a, b) =>
      b.appearance.year - a.appearance.year
      || Number(b.award.awardType === "major_award") - Number(a.award.awardType === "major_award")
      || prizeSize(b.award.id) - prizeSize(a.award.id)
      || a.award.name.localeCompare(b.award.name));
  const seen = new Set<string>();
  const winners: RecentWinner[] = [];
  for (const { appearance, award } of rows) {
    if (seen.has(appearance.bookId)) continue;
    const book = booksById.get(appearance.bookId);
    if (!book) continue;
    seen.add(book.id);
    winners.push({
      bookId: book.id,
      slug: book.slug,
      title: book.title,
      author: book.authors.map((author) => author.name).join(", "),
      ...(book.thumbnailUrl ? { thumbnailUrl: book.thumbnailUrl } : {}),
      prize: award.name,
      year: appearance.year,
      major: award.awardType === "major_award",
    });
    if (winners.length >= RECENT_WINNER_LIMIT) break;
  }
  return winners;
}

/**
 * Every winner grouped by prize program (all PROSE categories together, for example),
 * so "Surprise me" can pick a prize first and smaller prizes get a fair turn.
 */
export function buildSurpriseWinners(data: PublicData): SurpriseWinners {
  const booksById = new Map(data.books.map((book) => [book.id, book]));
  const awardsById = new Map(data.awards.map((award) => [award.id, award]));
  const programsById = new Map((data.awardPrograms ?? []).map((program) => [program.id, program]));
  const byPrize = new Map<string, Map<string, number>>();
  for (const appearance of data.appearances) {
    if (!isWin(appearance)) continue;
    const book = booksById.get(appearance.bookId);
    const award = awardsById.get(appearance.awardId);
    if (!book || !award) continue;
    const prizeName = (award.programId ? programsById.get(award.programId)?.name : undefined) ?? award.name;
    const winners = byPrize.get(prizeName) ?? new Map<string, number>();
    if (!winners.has(book.slug)) winners.set(book.slug, appearance.year);
    byPrize.set(prizeName, winners);
  }
  return {
    generatedAt: data.generatedAt,
    prizes: [...byPrize.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, winners]) => ({ name, winners: [...winners.entries()] })),
  };
}

function buildAwardRows(data: PublicData, appearancesByAwardId: Map<string, AwardAppearance[]>): BrowseAwardRow[] {
  const programRows: BrowseAwardRow[] = (data.awardPrograms ?? [])
    .map((program) => {
      const awards = data.awards.filter((award) => award.programId === program.id);
      if (awards.length < 2) return null;
      const awardIds = new Set(awards.map((award) => award.id));
      const appearances = data.appearances.filter((appearance) => awardIds.has(appearance.awardId));
      const years = appearances.map((appearance) => appearance.year);
      const subjects = unique(awards.flatMap((award) => award.subjectAreas));
      const bookTypes = [...new Set(awards.map((award) => effectiveBookType(award.bookType)))];
      const categories = awards.map((award) => award.categoryName ?? award.name).sort((a, b) => a.localeCompare(b));
      const description = `${awards.length} categories represented: ${categories.slice(0, 3).join(", ")}${categories.length > 3 ? ", ..." : ""}`;
      return {
        id: `program-${program.id}`,
        awardIds: [...awardIds],
        slug: program.slug,
        name: program.name,
        description,
        geography: program.geography,
        bookType: bookTypes.length === 1 ? bookTypes[0] : "mixed",
        bookTypes,
        subjects,
        submission: program.submission ?? awards.find((award) => award.submission)?.submission,
        typeLabel: `${awards.length} categories`,
        yearRange: years.length ? `${Math.min(...years)}-${Math.max(...years)}` : "Unknown",
        records: appearances.length,
        searchText: [program.name, description, program.geography, subjects.join(" "), categories.join(" ")].filter(Boolean).join(" ").toLowerCase(),
      };
    })
    .filter((row): row is NonNullable<typeof row> => Boolean(row));
  const groupedAwardIds = new Set(programRows.flatMap((row) => row.id.replace(/^program-/, "")).flatMap((programId) => data.awards.filter((award) => award.programId === programId).map((award) => award.id)));

  const awardRows: BrowseAwardRow[] = data.awards
    .filter((award) => !groupedAwardIds.has(award.id))
    .map((award) => {
      const appearances = appearancesByAwardId.get(award.id) ?? [];
      const years = appearances.map((appearance) => appearance.year);
      // Prefer public-facing description over `criteria` (which carries internal
      // coverageNotes / scraper caveats meant for provenance sections, not cards).
      const description = award.description ?? awardBrowseDescription(award);
      return {
        id: award.id,
        awardIds: [award.id],
        slug: award.slug,
        name: award.name,
        shortName: award.shortName,
        description,
        geography: award.geography,
        ...(award.bookType ? { bookType: award.bookType } : {}),
        bookTypes: [effectiveBookType(award.bookType)],
        subjects: award.subjectAreas,
        submission: award.submission,
        typeLabel: award.awardType === "award" ? "Award" : "Major award",
        yearRange: years.length ? `${Math.min(...years)}-${Math.max(...years)}` : "Unknown",
        records: appearances.length,
        searchText: [award.name, award.shortName, description, award.geography, award.subjectAreas.join(" ")].filter(Boolean).join(" ").toLowerCase(),
      };
    });

  return [...programRows, ...awardRows].filter((row) => row.records > 0);
}

function buildSubjectRows(
  key: BrowseFilterKey,
  data: PublicData,
  booksById: Map<string, Book>,
  statsByBookId: Map<string, BookStats>,
  awardsById: Map<string, Award>,
  programsById: Map<string, AwardProgram>,
): BrowseSubjectRow[] {
  const [region, type] = key.split(":") as [RegionFilter, TypeFilter];
  const bookIds = new Set<string>();
  const scoreByBook = new Map<string, number>();
  for (const appearance of data.appearances) {
    const award = awardsById.get(appearance.awardId);
    if (!award || !matchesAward(award, region, type, programsById)) continue;
    bookIds.add(appearance.bookId);
    scoreByBook.set(appearance.bookId, (scoreByBook.get(appearance.bookId) ?? 0) + appearanceScore(appearance.statusRank));
  }

  return browseSubjectDefinitions(data.subjects)
    .map((subject) => subjectRow(subject, browseSubjectNames(subject.name), data, booksById, statsByBookId, bookIds, scoreByBook))
    .filter((row): row is BrowseSubjectRow => Boolean(row))
    .sort((a, b) => b.bookCount - a.bookCount || a.name.localeCompare(b.name));
}

function subjectRow(
  subject: SubjectSummary,
  storedSubjectNames: readonly string[],
  data: PublicData,
  booksById: Map<string, Book>,
  statsByBookId: Map<string, BookStats>,
  filteredBookIds: Set<string>,
  scoreByBook: Map<string, number>,
): BrowseSubjectRow | undefined {
  const storedSubjectSet = new Set(storedSubjectNames);
  const subjectBooks = data.books.filter((book) => filteredBookIds.has(book.id) && book.subjects.some((name) => storedSubjectSet.has(name)));
  if (!subjectBooks.length) return undefined;
  const topBook = [...subjectBooks].sort((a, b) => (scoreByBook.get(b.id) ?? 0) - (scoreByBook.get(a.id) ?? 0) || (statsByBookId.get(b.id)?.score ?? 0) - (statsByBookId.get(a.id)?.score ?? 0) || a.title.localeCompare(b.title))[0];
  return {
    id: subject.id,
    slug: subject.slug,
    name: subject.name,
    ...(subject.bookType ? { bookType: subject.bookType } : {}),
    description: subject.description ?? subjectDeck(subject.name),
    bookCount: subjectBooks.length,
    topBook: topBook ? {
      id: topBook.id,
      slug: topBook.slug,
      title: topBook.title,
      author: topBook.authors.map((author) => author.name).join(", "),
      publicationYear: topBook.publicationYear,
    } : undefined,
    searchText: [subject.name, subject.description, subjectDeck(subject.name), topBook?.title, topBook?.authors.map((author) => author.name).join(" ")].filter(Boolean).join(" ").toLowerCase(),
  };
}

function browseSubjectDefinitions(subjects: SubjectSummary[]): SubjectSummary[] {
  const definitions = new Map<string, SubjectSummary>();
  for (const subject of subjects) {
    const name = rollupSubjectName(subject.name);
    if (definitions.has(name)) continue;
    definitions.set(name, name === HISTORY_SUBJECT ? {
      ...subject,
      id: "history",
      slug: rollupSubjectSlug(name),
      name,
      description: "History across the United States, the wider world, and transnational or general historical subjects.",
      sortOrder: Math.min(...subjects.filter((item) => HISTORY_SUBJECTS.includes(item.name as (typeof HISTORY_SUBJECTS)[number])).map((item) => item.sortOrder ?? Number.MAX_SAFE_INTEGER)),
    } : subject);
  }
  return [...definitions.values()];
}

function browseSubjectNames(subject: string): readonly string[] {
  return subject === HISTORY_SUBJECT ? HISTORY_SUBJECTS : [subject];
}

function matchesAward(award: Award, region: RegionFilter, type: TypeFilter, programsById: Map<string, AwardProgram>) {
  const isUs = isUsAward(award, programsById);
  if (region === "us" && !isUs) return false;
  if (region === "international" && isUs) return false;
  return matchesBookTypeFilter(award, type);
}

function matchesAwardRow(award: BrowseAwardRow, region: RegionFilter, type: TypeFilter) {
  const isUs = isUsGeography(award.geography);
  if (region === "us" && !isUs) return false;
  if (region === "international" && isUs) return false;
  return matchesBookTypeFilter(award, type);
}

function isUsAward(award: Award, programsById: Map<string, AwardProgram>) {
  const program = award.programId ? programsById.get(award.programId) : undefined;
  return isUsGeography(award.geography) || isUsGeography(program?.geography);
}

function isUsGeography(value?: string) {
  if (!value) return false;
  return /united states|u\.s\.|us publication|united states publication/i.test(value);
}

function bookSearchText(book: Book, data: PublicData, awardsById: Map<string, Award>) {
  const appearances = data.appearances
    .filter((appearance) => appearance.bookId === book.id)
    .map((appearance) => awardsById.get(appearance.awardId)?.name)
    .filter(Boolean)
    .join(" ");
  return [
    book.title,
    book.subtitle,
    // A reader searching the English translation's title should find the work even
    // though the catalog records it under its original title.
    book.englishEdition?.title,
    book.englishEdition?.isbn13,
    book.authors.map((author) => author.name).join(" "),
    data.publishers.find((publisher) => publisher.id === book.publisherId)?.name,
    data.imprints.find((imprint) => imprint.id === book.imprintId)?.name,
    book.subjects.join(" "),
    book.centralFigures.join(" "),
    book.experimentalSemanticProfile?.centralPlaces.map((place) => place.name).join(" "),
    book.experimentalSemanticProfile?.argument.present ? book.experimentalSemanticProfile.argument.statement : "",
    appearances,
    book.summary,
  ].filter(Boolean).join(" ").toLowerCase();
}

function appearanceScore(statusRank: number) {
  if (statusRank <= 1) return 10;
  if (statusRank <= 3) return 5;
  return 2;
}

/**
 * Flagship prize programs, in the order they lead a book's card when it has more than one.
 * An editorial choice: these are the prizes most readers recognize by name.
 */
const HEADLINE_FLAGSHIP_PROGRAMS = [
  "pulitzer-prize",
  "booker-prize",
  "national-book-awards",
  "international-booker-prize",
  "national-book-critics-circle-awards",
  "womens-prize-for-fiction",
  "womens-prize-nonfiction",
];

function headlineProgramRank(award: Award) {
  // The 1980-83 paperback categories mostly went to reissues of books already out in hardcover,
  // so they don't lead over the book's other honours, though they still count as a major prize.
  if (/\bpaperback\b/i.test(award.name)) return HEADLINE_FLAGSHIP_PROGRAMS.length;
  const index = award.programId ? HEADLINE_FLAGSHIP_PROGRAMS.indexOf(award.programId) : -1;
  return index === -1 ? HEADLINE_FLAGSHIP_PROGRAMS.length : index;
}

/**
 * Picks the honour to name on a book's card: wins before shortlists before longlists, then
 * flagship prizes, then other major prizes, then general prizes before subject prizes, then the earliest year.
 */
export function bookHeadline(
  appearances: AwardAppearance[],
  awardsById: Map<string, Award>,
  programsById: Map<string, AwardProgram>,
): BrowseBookHeadline | undefined {
  const ranked = appearances
    .map((appearance) => ({ appearance, award: awardsById.get(appearance.awardId) }))
    .filter((item): item is { appearance: AwardAppearance; award: Award } => Boolean(item.award) && headlineStatusRank(item.appearance.status) < 9)
    .sort((a, b) =>
      headlineStatusRank(a.appearance.status) - headlineStatusRank(b.appearance.status)
      || headlineProgramRank(a.award) - headlineProgramRank(b.award)
      || Number(b.award.awardType === "major_award") - Number(a.award.awardType === "major_award")
      || Number((b.award.scope ?? "general") === "general") - Number((a.award.scope ?? "general") === "general")
      || a.appearance.year - b.appearance.year
      || a.award.name.localeCompare(b.award.name));
  const best = ranked[0];
  if (!best) return undefined;
  return {
    label: headlineAwardLabel(best.award, best.award.programId ? programsById.get(best.award.programId) : undefined),
    status: best.appearance.status,
    year: best.appearance.year,
  };
}

function headlineStatusRank(status: AwardAppearance["status"]) {
  if (status === "winner" || status === "co_winner") return 0;
  if (status === "finalist" || status === "shortlist") return 1;
  if (status === "longlist") return 2;
  if (status === "honorable_mention" || status === "commended") return 3;
  return 9;
}

/** "Booker Prize: Fiction" reads as "Booker Prize"; names like "Pulitzer Prize in Fiction" stay whole. */
export function headlineAwardLabel(award: Award, program?: AwardProgram) {
  const separator = award.name.match(/:\s| — /);
  if (separator?.index) return award.name.slice(0, separator.index).trim();
  return award.name || program?.name || award.id;
}

function unique(values: string[]) {
  return [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function awardBrowseDescription(award: Award) {
  if (award.programId && PROGRAM_PUBLIC_DESCRIPTIONS[award.programId]) return PROGRAM_PUBLIC_DESCRIPTIONS[award.programId];

  const subjects = award.subjectAreas.filter((subject) => subject !== "Nonfiction" && subject !== "Fiction").slice(0, 2);
  const defaultScope = effectiveBookType(award.bookType) === "fiction" ? "fiction" : "nonfiction";
  const scope = subjects.length ? subjects.join(" and ").toLowerCase() : defaultScope;
  return `${award.name} recognizes award-listed ${scope} books in the current prize corpus.`;
}

function groupBy<T>(items: T[], keyFor: (item: T) => string) {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = keyFor(item);
    map.set(key, [...(map.get(key) ?? []), item]);
  }
  return map;
}

function subjectDeck(name: string) {
  const decks: Record<string, string> = {
    "American History": "United States history, from pre-colonial period to present day.",
    "World History": "Global and international history.",
    Biography: "Life stories of individuals.",
    "Memoir & Autobiography": "Personal narratives and life experiences.",
    "Politics & Government": "Political systems, theory, and public policy.",
    "Society & Culture": "Social issues, customs, and cultural studies.",
    "Journalism & Reportage": "Journalistic works and on-the-ground reporting.",
    Science: "Scientific discoveries and explanations.",
  };
  return decks[name] ?? `${name} books and related award records.`;
}
