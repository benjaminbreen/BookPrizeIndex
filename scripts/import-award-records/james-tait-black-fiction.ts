import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import {
  cleanText,
  fetchHtml,
  htmlToPlainText,
  normalizeAuthorList,
  readPrizeRegistry,
  slugify,
  writeRawAwardRecords,
} from "./helpers";

const PRIZE_ID = "james-tait-black-prizes";
const CATEGORY_ID = "james-tait-black-fiction";
const OUTPUT_FILE = "james-tait-black-fiction.json";

/** University of Edinburgh library guide listing shortlisted fiction titles since 1995. */
export const SHORTLIST_SOURCE_URL = "https://edinburgh-uk.libguides.com/jtbp/fiction";
const SHORTLIST_SOURCE_LABEL = "University of Edinburgh Library subject guide: James Tait Black Prizes, Fiction";

/**
 * The winners archive stops at the 2024 prize year (publication year), so the
 * most recent winner comes from the University's official announcement. main()
 * checks that the announcement still names this title before using it.
 */
export const LATEST_WINNER = {
  year: 2025,
  title: "On the Greenwich Line",
  authors: ["Shady Lewis"],
  translators: ["Katharine Halls"],
  publisher: "Peirene Press",
  sourceUrl: "https://www.ed.ac.uk/news/tales-of-identity-and-uprising-win-book-awards",
  sourceLabel: "University of Edinburgh official winner announcement",
};

/**
 * The official archive runs a few prize years that honoured two books by one
 * author into a single line. Each is split into one record per book, keyed to
 * the exact archive text so an upstream rewording fails loudly instead of
 * silently changing records.
 */
const TWO_BOOK_AWARDS: Record<string, string[]> = {
  // Keyed by title after lowercaseMinorTitleWords.
  "1934:Robert Graves:I, Claudius and Claudius the God": ["I, Claudius", "Claudius the God"],
  "1938:C. S. Forester:A Ship of the Line and Flying Colours": ["A Ship of the Line", "Flying Colours"],
  "1954:C. P. Snow:The New Men and the Masters in sequence": ["The New Men", "The Masters"],
};

/**
 * Spelling corrections for official-source text, each keyed to the exact
 * source string. Winner-archive names are corrected to the spelling used by
 * the University's own library guide for the same book.
 */
const NAME_CORRECTIONS: Record<string, { value: string; note: string }> = {
  "Tatjani Soli": { value: "Tatjana Soli", note: "The winners archive spells the author \"Tatjani Soli\"; the University library guide spells it \"Tatjana Soli\"." },
  IanMcEwan: { value: "Ian McEwan", note: "The library guide runs the author's name together as \"IanMcEwan\"." },
  "Michael Faber": { value: "Michel Faber", note: "The source spells the author \"Michael Faber\"; the author is Michel Faber." },
  "Rose Macauley": { value: "Rose Macaulay", note: "The source spells the author \"Rose Macauley\"; the author is Rose Macaulay." },
};

/** Title misspellings in the sources, keyed to the exact source string. */
const TITLE_CORRECTIONS: Record<string, { value: string; note: string }> = {
  "Sputnic Caledonia": { value: "Sputnik Caledonia", note: "The source spells the title \"Sputnic Caledonia\"; the published title is Sputnik Caledonia." },
  Nocturners: { value: "Nocturnes", note: "The source spells the title \"Nocturners\"; the published title is Nocturnes." },
};

const MINOR_TITLE_WORDS = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "into", "nor", "of", "on", "or", "the", "to", "with"]);

/**
 * The winners archive capitalizes every word ("The Heart Of The Matter").
 * Lowercases short function words except at the start or after a colon, which
 * matches how the other prize sources print the same titles.
 */
export function lowercaseMinorTitleWords(title: string) {
  return title
    .split(" ")
    .map((word, index, words) => {
      const afterColon = index > 0 && words[index - 1].endsWith(":");
      return index > 0 && !afterColon && MINOR_TITLE_WORDS.has(word.toLowerCase()) ? word.toLowerCase() : word;
    })
    .join(" ");
}

function correctTitle(title: string, notes: string[]) {
  const correction = TITLE_CORRECTIONS[title];
  if (!correction) return title;
  notes.push(correction.note);
  return correction.value;
}

type ParsedEntry = {
  year: number;
  title: string;
  authors: string[];
  translators: string[];
  publisher?: string;
  notes: string[];
};

/** Parses the official winners archive (one list item per prize year, publication-year labels). */
export function parseJamesTaitBlackFictionWinners(html: string): ParsedEntry[] {
  const start = html.indexOf("Winners of the James Tait Black Prize for Fiction");
  if (start < 0) throw new Error("Could not find James Tait Black fiction winner list");
  const entries: ParsedEntry[] = [];

  for (const match of html.slice(start).matchAll(/<li>([\s\S]*?)<\/li>/g)) {
    const line = htmlToPlainText(match[1]);
    // Year endings seen: "- 2024", "- (2023 winner)", "(Faber and Faber) 2016".
    const yearMatch = line.match(/(?:\s+-\s+|\s+)\(?((?:19|20)\d{2})(?:\s+winner)?\)?$/i);
    if (!yearMatch) continue;
    const year = Number(yearMatch[1]);
    let body = cleanText(line.slice(0, yearMatch.index).replace(/\s+-\s*$/, ""));
    const joint = /^Joint Award:\s*/i.test(body);
    body = body.replace(/^Joint Award:\s*/i, "");
    const parts = joint ? body.split(/\s+and\s+(?=[^-]+?\s+-\s+)/) : [body];

    for (const part of parts) {
      const entry = parseAuthorDashTitle(year, part);
      if (!entry) throw new Error(`Could not parse James Tait Black fiction winner line: ${line}`);
      const split = TWO_BOOK_AWARDS[`${year}:${entry.authors.join(" and ")}:${entry.title}`];
      if (split) {
        for (const title of split) {
          entries.push({ ...entry, title, notes: [...entry.notes, `The prize was awarded for two books, listed together by the source as "${entry.title}".`] });
        }
      } else {
        entries.push(entry);
      }
    }
  }
  return entries;
}

function parseAuthorDashTitle(year: number, input: string): ParsedEntry | undefined {
  const match = input.match(/^(.*?)\s+-\s+(.+)$/);
  if (!match) return undefined;
  const notes: string[] = [];
  let authorText = cleanText(match[1]);
  let titleText = cleanText(match[2]);
  const translators: string[] = [];

  const translated = authorText.match(/^(.*?),\s*translated by\s+(.+)$/i);
  if (translated) {
    authorText = cleanText(translated[1]);
    translators.push(...normalizeAuthorList(translated[2]));
  }
  // 1942: the archive credits the translator ("Arthur Whaley - Monkey By Wu Ch'eng-en").
  const translatedWork = titleText.match(/^(.+?)\s+By\s+(.+)$/);
  if (translatedWork && year === 1942) {
    notes.push(`The source lists "${authorText} - ${titleText}": the prize went to a translation of a work by ${cleanText(translatedWork[2])}.`);
    if (authorText === "Arthur Whaley") notes.push("The translator's name is spelled \"Arthur Whaley\" in the source and corrected to Arthur Waley.");
    translators.push(authorText === "Arthur Whaley" ? "Arthur Waley" : authorText);
    authorText = cleanText(translatedWork[2]);
    titleText = cleanText(translatedWork[1]);
  }

  const publisherMatch = titleText.match(/^(.*)\s+\(([^()]*)\)$/);
  const title = correctTitle(lowercaseMinorTitleWords(cleanText(publisherMatch ? publisherMatch[1] : titleText)), notes);
  const publisher = publisherMatch ? cleanText(publisherMatch[2]) : undefined;
  const authors = normalizeAuthorList(authorText).map((author) => correctName(author, notes));
  if (!authors.length || !title) return undefined;
  return { year, title, authors, translators, publisher, notes };
}

/** Parses the library guide's "Shortlisted titles" box: <h4>YEAR</h4> then one <p> per book. */
export function parseJamesTaitBlackFictionShortlists(html: string): ParsedEntry[] {
  const start = html.indexOf("Shortlisted titles");
  if (start < 0) throw new Error("Could not find James Tait Black fiction shortlists");
  const endMarker = html.indexOf("availability of early shortlist", start);
  const section = html.slice(start, endMarker > start ? endMarker : undefined);
  const entries: ParsedEntry[] = [];

  const yearBlocks = section.split(/<h4[^>]*>/i).slice(1);
  for (const block of yearBlocks) {
    const yearMatch = htmlToPlainText(block.split(/<\/h4>/i)[0] ?? "").match(/^((?:19|20)\d{2})$/);
    if (!yearMatch) continue;
    const year = Number(yearMatch[1]);
    for (const paragraph of block.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)) {
      const text = htmlToPlainText(paragraph[1]);
      if (!text) continue;
      const match = text.match(/^(.+?)\s+by\s+(.+)$/);
      if (!match) throw new Error(`Could not parse James Tait Black fiction shortlist line: ${text}`);
      const notes: string[] = [];
      let rest = cleanText(match[2]);
      let publisher: string | undefined;
      const publisherMatch = rest.match(/^(.*?)\s*\(([^()]*)\)$/);
      if (publisherMatch) {
        rest = cleanText(publisherMatch[1]);
        publisher = cleanText(publisherMatch[2]);
      }
      const translators: string[] = [];
      let language: string | undefined;
      const translated = rest.match(/^(.*?),\s*translated(?:\s+from\s+(?:the\s+)?(\p{L}+))?\s+by\s+(.+)$/iu);
      if (translated) {
        rest = cleanText(translated[1]);
        language = translated[2];
        translators.push(...normalizeAuthorList(translated[3]));
      }
      const authors = normalizeAuthorList(rest).map((author) => correctName(author, notes));
      entries.push({ year, title: correctTitle(cleanText(match[1]), notes), authors, translators, publisher, notes: language ? [...notes, `Translated from ${language}.`] : notes });
    }
  }
  return entries;
}

function correctName(name: string, notes: string[]) {
  const correction = NAME_CORRECTIONS[name];
  if (!correction) return name;
  notes.push(correction.note);
  return correction.value;
}

const LANGUAGE_CODES: Record<string, string> = { arabic: "ar", finnish: "fi" };

export function buildJamesTaitBlackFictionRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  winners: ParsedEntry[],
  shortlists: ParsedEntry[],
  latestWinner?: typeof LATEST_WINNER,
): RawAwardRecord[] {
  const toRecord = (
    entry: ParsedEntry,
    status: RawAwardRecord["status"],
    source: { url: string; label: string },
  ): RawAwardRecord => {
    const languageNote = entry.notes.find((note) => /^Translated from /.test(note));
    const language = languageNote ? LANGUAGE_CODES[languageNote.replace(/^Translated from |\.$/g, "").toLowerCase()] : undefined;
    const notes = [...entry.notes, category.officialUrl ? `Official award URL: ${category.officialUrl}` : ""].filter(Boolean).join(" ");
    return {
      awardId: prize.id,
      awardName: prize.name,
      categoryId: category.id,
      categoryName: category.name,
      bookType: category.bookType ?? "fiction",
      year: entry.year,
      status,
      title: entry.title,
      authors: entry.authors,
      ...(entry.translators.length ? { translators: entry.translators } : {}),
      ...(entry.publisher ? { publisher: entry.publisher } : {}),
      ...(language ? { originalLanguage: language, englishEdition: { status: "confirmed" as const, title: entry.title } } : {}),
      sourceUrl: source.url,
      sourceLabel: source.label,
      sourceConfidence: "official",
      notes: notes || undefined,
    };
  };

  const archive = { url: category.sourceUrl, label: category.sourceLabel };
  const winnerEntries = [...winners];
  if (latestWinner && !winnerEntries.some((entry) => entry.year === latestWinner.year)) {
    winnerEntries.push({ ...latestWinner, notes: ["The winners archive has not yet added this prize year; the winner is taken from the University's announcement."] });
  }
  const records = winnerEntries.map((entry) => toRecord(
    entry,
    "winner",
    entry.year === latestWinner?.year && !winners.some((w) => w.year === entry.year)
      ? { url: latestWinner.sourceUrl, label: latestWinner.sourceLabel }
      : archive,
  ));

  // Shortlists include each year's winner; skip the entry that matches a winner by
  // title or by author surname (the two official pages spell some names differently).
  const surname = (name: string) => slugify(name.split(/\s+/).pop() ?? name);
  for (const entry of shortlists) {
    const yearWinners = winnerEntries.filter((winner) => winner.year === entry.year);
    const isWinner = yearWinners.some((winner) =>
      slugify(winner.title) === slugify(entry.title)
      || winner.authors.some((author) => entry.authors.some((other) => surname(author) === surname(other))));
    if (isWinner) continue;
    records.push(toRecord(entry, "shortlist", { url: SHORTLIST_SOURCE_URL, label: SHORTLIST_SOURCE_LABEL }));
  }

  const winnerCounts = new Map<number, Set<string>>();
  for (const record of records.filter((r) => r.status === "winner")) {
    winnerCounts.set(record.year, (winnerCounts.get(record.year) ?? new Set()).add(record.authors.join("+")));
  }
  return records
    // A year is a joint award only when different authors won; one author's two-book award stays "winner".
    .map((record): RawAwardRecord => (record.status === "winner" && (winnerCounts.get(record.year)?.size ?? 0) > 1 ? { ...record, status: "co_winner" } : record))
    .sort((a, b) => b.year - a.year || statusRank(a.status) - statusRank(b.status) || a.title.localeCompare(b.title));
}

function statusRank(status: RawAwardRecord["status"]) {
  if (status === "winner" || status === "co_winner") return 1;
  if (status === "shortlist") return 2;
  return 9;
}

function readArg(flag: string) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main() {
  const registry = await readPrizeRegistry();
  const prize = registry.find((entry) => entry.id === PRIZE_ID);
  if (!prize) throw new Error(`Missing ${PRIZE_ID} in sources/prizes.json`);
  const category = prize.categories.find((entry) => entry.id === CATEGORY_ID);
  if (!category) throw new Error(`Missing ${CATEGORY_ID} in sources/prizes.json`);

  const load = async (flag: string, url: string) => {
    const file = readArg(flag);
    return file ? fs.readFile(file, "utf8") : fetchHtml(url);
  };
  const winnersHtml = await load("--winners-html", category.sourceUrl);
  const shortlistHtml = await load("--shortlist-html", SHORTLIST_SOURCE_URL);
  const announcementHtml = await load("--announcement-html", LATEST_WINNER.sourceUrl);
  if (!htmlToPlainText(announcementHtml).includes(`fiction prize is ${LATEST_WINNER.title} by ${LATEST_WINNER.authors[0]}`)) {
    throw new Error(`The announcement at ${LATEST_WINNER.sourceUrl} no longer names ${LATEST_WINNER.title}; review LATEST_WINNER.`);
  }

  const records = buildJamesTaitBlackFictionRecords(
    prize,
    category,
    parseJamesTaitBlackFictionWinners(winnersHtml),
    parseJamesTaitBlackFictionShortlists(shortlistHtml),
    LATEST_WINNER,
  );
  const years = records.map((record) => record.year);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/james-tait-black-fiction.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    shortlistSourceUrl: SHORTLIST_SOURCE_URL,
    notes: "Winners from the official archive (publication-year labels; prizes are announced the following year), the latest winner from the University's announcement, and shortlists from the University library guide (1995 and 1997 onward; none listed for 1996).",
    winners: records.filter((r) => r.status === "winner" || r.status === "co_winner").length,
    shortlisted: records.filter((r) => r.status === "shortlist").length,
    yearRange: years.length ? `${Math.min(...years)}-${Math.max(...years)}` : "none",
  });
  console.log(`Imported ${records.length} James Tait Black fiction records.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
