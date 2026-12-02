/**
 * Draws the books for the subject gold set: the sample a person labels blind so
 * the LLM subject classifier can be measured and tuned against it.
 *
 * The sample leans toward books the classifier was unsure about and toward the
 * boundaries it is known to blur (Biography vs Memoir, the three History
 * subjects, Literary vs other fiction). It also picks fiction whose summaries
 * hint at the genres being added (horror, satire, war, family saga). About a
 * third of each group is held out for the final check, and a few books are shown
 * twice, unmarked, to measure how consistent the labeller is.
 *
 * Writes sources/gold/subject-sample.json. Refuses to replace a sample that
 * already has labels unless --force is passed.
 *
 *   npx tsx scripts/subject-gold-sample.ts
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { effectiveBookType } from "../lib/book-type";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const catalogPath = path.join(root, "data", "cache", "catalog.full.generated.json");
export const samplePath = path.join(root, "sources", "gold", "subject-sample.json");
export const labelsPath = path.join(root, "sources", "gold", "subject-labels.json");

const MIN_SUMMARY_CHARS = 150;
const SEED = "subject-gold-2026-12";

export type GoldBookType = "fiction" | "nonfiction";

export type GoldCandidate = {
  id: string;
  title: string;
  authors: string[];
  year?: number;
  bookType: GoldBookType;
  summary: string;
  thumbnailUrl?: string;
  awards: string[];
  primarySubject?: string;
  secondarySubjects: string[];
  confidence?: string;
};

export type Stratum = {
  id: string;
  bookType: GoldBookType;
  count: number;
  /** Matches by current primary subject. */
  subjects?: string[];
  /** Matches any book of the type whose primary subject is not claimed by another stratum. */
  otherSubjects?: boolean;
  /** Matches by summary text, whatever the current subject. */
  summaryPattern?: RegExp;
};

export type GoldItem = {
  key: string;
  bookId: string;
  title: string;
  authors: string[];
  year?: number;
  bookType: GoldBookType;
  summary: string;
  thumbnailUrl?: string;
  awards: string[];
  stratum: string;
  /** review: added after the December 2026 rerun to check books whose primary subject changed. */
  split: "tune" | "holdout" | "repeat" | "review";
  repeatOf?: string;
  current: { primarySubject?: string; secondarySubjects: string[]; confidence?: string };
  /** For review items, the classification after the rerun; `current` holds the one before it. */
  rerun?: { primarySubject?: string; secondarySubjects: string[]; confidence?: string };
};

/** Summary-hint strata come first so the subject strata cannot use those books up. */
export const DEFAULT_STRATA: Stratum[] = [
  { id: "fiction:hint-horror", bookType: "fiction", count: 5, summaryPattern: /\b(horror|gothic|haunt\w*|ghosts?|supernatural)\b/i },
  { id: "fiction:hint-comic", bookType: "fiction", count: 5, summaryPattern: /\b(satir\w*|comic novel|comedy|hilarious|farce|darkly funny)\b/i },
  { id: "fiction:hint-war", bookType: "fiction", count: 5, summaryPattern: /\b(soldiers?|battlefields?|the front|combat|regiment|platoon)\b/i },
  { id: "fiction:hint-saga", bookType: "fiction", count: 5, summaryPattern: /\b(family saga|generations|multigenerational|multi-generational)\b/i },
  { id: "fiction:literary", bookType: "fiction", count: 30, subjects: ["Literary Fiction"] },
  { id: "fiction:historical", bookType: "fiction", count: 12, subjects: ["Historical Fiction"] },
  { id: "fiction:speculative", bookType: "fiction", count: 10, subjects: ["Speculative Fiction"] },
  { id: "fiction:mystery", bookType: "fiction", count: 10, subjects: ["Mystery, Crime & Thriller"] },
  { id: "fiction:short", bookType: "fiction", count: 8, subjects: ["Short Stories & Novellas"] },
  { id: "nonfiction:biography", bookType: "nonfiction", count: 8, subjects: ["Biography"] },
  { id: "nonfiction:memoir", bookType: "nonfiction", count: 8, subjects: ["Memoir & Autobiography"] },
  { id: "nonfiction:history", bookType: "nonfiction", count: 12, subjects: ["American History", "World History", "History"] },
  { id: "nonfiction:society", bookType: "nonfiction", count: 6, subjects: ["Society & Culture"] },
  { id: "nonfiction:race", bookType: "nonfiction", count: 4, subjects: ["Race & Ethnicity"] },
  { id: "nonfiction:politics", bookType: "nonfiction", count: 4, subjects: ["Politics & Government"] },
  { id: "nonfiction:journalism", bookType: "nonfiction", count: 4, subjects: ["Journalism & Reportage"] },
  { id: "nonfiction:arts", bookType: "nonfiction", count: 4, subjects: ["Arts & Criticism"] },
  { id: "nonfiction:other", bookType: "nonfiction", count: 10, otherSubjects: true },
];

export const DEFAULT_REPEATS: Record<GoldBookType, number> = { fiction: 6, nonfiction: 4 };

/** Small seeded PRNG so the same catalog always gives the same sample. */
export function seededRandom(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(values: T[], random: () => number) {
  const out = [...values];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function matches(stratum: Stratum, book: GoldCandidate, claimedSubjects: Set<string>) {
  if (book.bookType !== stratum.bookType) return false;
  if (stratum.summaryPattern) return stratum.summaryPattern.test(book.summary);
  if (stratum.otherSubjects) return !book.primarySubject || !claimedSubjects.has(book.primarySubject);
  return Boolean(book.primarySubject && stratum.subjects?.includes(book.primarySubject));
}

/**
 * Picks each stratum's books, half from those the classifier was not highly
 * confident about where there are enough, then orders fiction before nonfiction
 * (shuffled within each) and inserts the unmarked repeats late in each block.
 */
export function selectGoldSample(
  candidates: GoldCandidate[],
  { strata = DEFAULT_STRATA, repeats = DEFAULT_REPEATS, seed = SEED }: { strata?: Stratum[]; repeats?: Record<GoldBookType, number>; seed?: string } = {},
): GoldItem[] {
  const random = seededRandom(seed);
  const claimedSubjects = new Set(strata.flatMap((stratum) => stratum.subjects ?? []));
  const used = new Set<string>();
  const picked: Array<Omit<GoldItem, "key">> = [];

  for (const stratum of strata) {
    const pool = shuffle(candidates.filter((book) => !used.has(book.id) && matches(stratum, book, claimedSubjects)), random);
    const unsure = pool.filter((book) => book.confidence !== "high");
    const chosen = [...unsure.slice(0, Math.ceil(stratum.count / 2))];
    for (const book of pool) {
      if (chosen.length >= stratum.count) break;
      if (!chosen.includes(book)) chosen.push(book);
    }
    chosen.forEach((book, index) => {
      used.add(book.id);
      picked.push({
        bookId: book.id,
        title: book.title,
        authors: book.authors,
        year: book.year,
        bookType: book.bookType,
        summary: book.summary,
        thumbnailUrl: book.thumbnailUrl,
        awards: book.awards,
        stratum: stratum.id,
        split: index % 3 === 2 ? "holdout" : "tune",
        current: { primarySubject: book.primarySubject, secondarySubjects: book.secondarySubjects, confidence: book.confidence },
      });
    });
  }

  const ordered: Array<Omit<GoldItem, "key">> = [];
  for (const bookType of ["fiction", "nonfiction"] as const) {
    const block = shuffle(picked.filter((item) => item.bookType === bookType), random);
    // Repeat only books from the first half, and insert the copies in the last
    // 40%, so the labeller sees plenty of other books in between.
    const sources = shuffle(block.slice(0, Math.floor(block.length / 2)), random).slice(0, repeats[bookType]);
    const withRepeats = [...block];
    for (const source of sources) {
      const start = Math.ceil(withRepeats.length * 0.6);
      const at = start + Math.floor(random() * (withRepeats.length - start + 1));
      withRepeats.splice(at, 0, { ...source, split: "repeat", repeatOf: source.bookId });
    }
    ordered.push(...withRepeats);
  }

  const keyByBookId = new Map<string, string>();
  return ordered.map((item, index) => {
    const key = `item-${String(index + 1).padStart(3, "0")}`;
    if (item.split !== "repeat") keyByBookId.set(item.bookId, key);
    return { key, ...item };
  }).map((item) => (item.split === "repeat" ? { ...item, repeatOf: keyByBookId.get(item.bookId) } : item));
}

type CatalogBook = {
  id: string;
  title: string;
  authors: Array<{ name: string }>;
  bookType?: string;
  publicationYear?: number;
  summary?: string;
  thumbnailUrl?: string;
  primarySubject?: string;
  secondarySubjects?: string[];
  confidence?: string;
};

type Catalog = {
  books: CatalogBook[];
  awards: Array<{ id: string; name: string }>;
  appearances: Array<{ bookId: string; awardId: string; year?: number; status?: string }>;
};

export function goldCandidates(catalog: Catalog): GoldCandidate[] {
  const awardName = new Map(catalog.awards.map((award) => [award.id, award.name]));
  const awardsByBook = new Map<string, string[]>();
  for (const appearance of catalog.appearances) {
    const name = awardName.get(appearance.awardId);
    if (!name) continue;
    const label = `${name}, ${appearance.year ?? "n.d."}${appearance.status ? ` (${appearance.status})` : ""}`;
    const list = awardsByBook.get(appearance.bookId) ?? [];
    if (!list.includes(label)) list.push(label);
    awardsByBook.set(appearance.bookId, list);
  }
  return catalog.books.flatMap((book) => {
    const type = effectiveBookType(book.bookType as Parameters<typeof effectiveBookType>[0]);
    if (type !== "fiction" && type !== "nonfiction") return [];
    const summary = (book.summary ?? "").trim();
    if (summary.length < MIN_SUMMARY_CHARS) return [];
    return [{
      id: book.id,
      title: book.title,
      authors: book.authors.map((author) => author.name),
      year: book.publicationYear,
      bookType: type,
      summary,
      thumbnailUrl: book.thumbnailUrl,
      awards: (awardsByBook.get(book.id) ?? []).slice(0, 6),
      primarySubject: book.primarySubject,
      secondarySubjects: book.secondarySubjects ?? [],
      confidence: book.confidence,
    }];
  });
}

async function main() {
  const force = process.argv.includes("--force");
  const labels = await fs.readFile(labelsPath, "utf8").then((text) => JSON.parse(text) as { labels?: Record<string, unknown> }).catch(() => undefined);
  if (labels?.labels && Object.keys(labels.labels).length && !force) {
    throw new Error(`${path.relative(root, labelsPath)} already has labels for the current sample. Pass --force to draw a new sample anyway.`);
  }
  const catalog = JSON.parse(await fs.readFile(catalogPath, "utf8")) as Catalog;
  const items = selectGoldSample(goldCandidates(catalog));
  await fs.mkdir(path.dirname(samplePath), { recursive: true });
  await fs.writeFile(samplePath, `${JSON.stringify({ seed: SEED, generatedAt: new Date().toISOString(), items }, null, 2)}\n`);
  const counts = items.reduce<Record<string, number>>((acc, item) => ({ ...acc, [`${item.bookType}:${item.split}`]: (acc[`${item.bookType}:${item.split}`] ?? 0) + 1 }), {});
  console.log(`Wrote ${items.length} items to ${path.relative(root, samplePath)}`, counts);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
