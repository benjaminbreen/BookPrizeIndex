import { effectiveBookType, type BookType } from "../../lib/book-type";
import { clean, normalizeAuthorKey, normalizeTitleForMatch, slugify } from "./text";

export type TitleCandidate = {
  title: string;
  authors: string[];
  bookType?: BookType;
};

export type CanonicalTitleResolverOptions = {
  distinctPairs?: ReadonlySet<string>;
};

export type CanonicalTitleResolver = {
  resolve: (title: string, authors: string[], bookType?: BookType) => string;
  resolveBookId: (bookId: string) => string;
};

/**
 * Resolve shorter title variants by the same author into a fuller title when
 * the longer title is clearly an extended/subtitled form of the same work.
 *
 * Guardrails (critical once fiction + series/sequels share the catalog):
 * - Never collapse titles across incompatible `bookType` buckets (e.g. fiction
 *   vs. nonfiction by the same author).
 * - Unless the shorter title already contains a colon (indicating an already
 *   truncated subtitle such as "Gulag: A History" -> "Gulag: A History of the
 *   Soviet Camps"), require an explicit punctuation/edition boundary after the
 *   matched prefix so sequels and distinct titles ("Dune" vs "Dune Messiah",
 *   "Lincoln" vs "Lincoln in the Bardo", "Matisse" vs "Matisse the Master") do
 *   not falsely merge.
 * - Never auto-merge a pair explicitly listed in `sources/book-distinct-pairs.json`.
 */
export function buildCanonicalTitleResolver(
  candidates: TitleCandidate[],
  options: CanonicalTitleResolverOptions = {},
): CanonicalTitleResolver {
  const distinctPairs = options.distinctPairs ?? new Set<string>();
  const titlesByGroup = new Map<string, string[]>();
  const authorByGroup = new Map<string, string>();
  for (const candidate of candidates) {
    const title = clean(candidate.title);
    const authorKey = normalizeAuthorKey(candidate.authors);
    if (!title || !authorKey) continue;
    const typeKey = effectiveBookType(candidate.bookType);
    const groupKey = `${typeKey}::${authorKey}`;
    authorByGroup.set(groupKey, authorKey);
    titlesByGroup.set(groupKey, [...(titlesByGroup.get(groupKey) ?? []), title]);
  }

  const aliases = new Map<string, string>();
  const bookIdAliases = new Map<string, string>();
  for (const [groupKey, titles] of titlesByGroup) {
    const authorKey = authorByGroup.get(groupKey)!;
    const authors = authorKey.split("|").join(" and ");
    const uniqueTitles = [...new Set(titles)].sort((a, b) => b.length - a.length || a.localeCompare(b));
    for (const title of uniqueTitles) {
      const oldBookId = `book-${slugify(`${title}-${authors}`)}`;
      const canonical = uniqueTitles.find((candidate) => {
        if (!isFullerTitleFor(candidate, title)) return false;
        const candidateBookId = `book-${slugify(`${candidate}-${authors}`)}`;
        return !distinctPairs.has(distinctPairKey(oldBookId, candidateBookId));
      }) ?? title;
      aliases.set(`${groupKey}::${normalizeTitleForMatch(title)}`, canonical);
      const canonicalBookId = `book-${slugify(`${canonical}-${authors}`)}`;
      if (oldBookId !== canonicalBookId) bookIdAliases.set(oldBookId, canonicalBookId);
    }
  }

  return {
    resolve(title: string, authors: string[], bookType?: BookType) {
      const cleanedTitle = clean(title);
      const authorKey = normalizeAuthorKey(authors);
      const groupKey = `${effectiveBookType(bookType)}::${authorKey}`;
      return aliases.get(`${groupKey}::${normalizeTitleForMatch(cleanedTitle)}`) ?? cleanedTitle;
    },
    resolveBookId(bookId: string) {
      return bookIdAliases.get(bookId) ?? bookId;
    },
  };
}

export function distinctPairKey(a: string, b: string) {
  return [a, b].sort().join("::");
}

export function isFullerTitleFor(candidate: string, title: string) {
  if (candidate === title || candidate.length <= title.length) return false;
  const candidateKey = normalizeTitleForMatch(candidate);
  const titleKey = normalizeTitleForMatch(title);
  if (!candidateKey.startsWith(`${titleKey} `)) return false;
  const remainder = candidateKey.slice(titleKey.length).trim();
  if (!remainder || remainder.length < 3) return false;
  return hasSubtitleOrEditionBoundary(candidate, title);
}

function hasSubtitleOrEditionBoundary(candidate: string, shortTitle: string) {
  // Already-subtitled titles may simply be truncated mid-subtitle across lists
  // (e.g. "Gulag: A History" vs "Gulag: A History of the Soviet Camps").
  if (shortTitle.includes(":")) return true;
  const tokens = normalizeTitleForMatch(shortTitle).split(" ").filter(Boolean);
  if (!tokens.length) return false;
  const escaped = tokens.map((token) => token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const prefixPattern = new RegExp(
    `^[\\s"“‘']*${escaped.join("[\\s.,'’\\-]+")}[\\s"”’']*`,
    "i",
  );
  const normalizedCandidate = clean(candidate)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/['\u2018\u2019]/g, "");
  const match = normalizedCandidate.match(prefixPattern);
  if (!match) return false;
  const rest = normalizedCandidate.slice(match[0].length).trim();
  return /^[:;,.?!—–\-(]|^or\s+/i.test(rest);
}
