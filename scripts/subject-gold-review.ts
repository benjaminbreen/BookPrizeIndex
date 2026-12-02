/**
 * Review step for the nonfiction subject rerun of December 2026.
 *
 * Default: compares each nonfiction book's primary subject before the rerun
 * (data/cache/catalog.before-gold.json) with after it (the rebuilt
 * data/cache/catalog.full.generated.json), and adds about 25 changed books to the
 * gold sample as blind labelling items, spread across the most common kinds of
 * change. The labelling page then shows only those items.
 *
 * --score: once they are labelled, reports how often the old and the new
 * primary match the hand label, on these review items and on the earlier
 * nonfiction labels.
 *
 *   npx tsx scripts/subject-gold-review.ts
 *   npx tsx scripts/subject-gold-review.ts --score
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { goldCandidates, labelsPath, samplePath, seededRandom, type GoldCandidate, type GoldItem } from "./subject-gold-sample";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const beforePath = path.join(root, "data", "cache", "catalog.before-gold.json");
const afterPath = path.join(root, "data", "cache", "catalog.full.generated.json");
const focusPath = path.join(root, "sources", "gold", "subject-focus.json");
const REVIEW_COUNT = 25;

type Catalog = Parameters<typeof goldCandidates>[0];
export type Change = { before: GoldCandidate; after: GoldCandidate };

/**
 * Takes one book from each kind of change (old primary to new primary), most
 * common kinds first, then a second round, until `count` books are chosen. This
 * reviews the shifts that move the most books while still covering rarer ones.
 */
export function pickReviewChanges(changes: Change[], count: number, seed = "subject-review-2026-12") {
  const random = seededRandom(seed);
  const byKind = new Map<string, Change[]>();
  for (const change of changes) {
    const kind = `${change.before.primarySubject} -> ${change.after.primarySubject}`;
    byKind.set(kind, [...(byKind.get(kind) ?? []), change]);
  }
  const kinds = [...byKind.entries()]
    .sort(([a, x], [b, y]) => y.length - x.length || a.localeCompare(b))
    .map(([kind, list]) => ({ kind, list: list.map((item) => ({ item, order: random() })).sort((a, b) => a.order - b.order).map(({ item }) => item) }));
  const picked: Array<{ kind: string; change: Change }> = [];
  for (let round = 0; picked.length < count && kinds.some(({ list }) => list.length > round); round++) {
    for (const { kind, list } of kinds) {
      if (picked.length >= count) break;
      if (list[round]) picked.push({ kind, change: list[round] });
    }
  }
  return picked;
}

async function queue() {
  const before = new Map(goldCandidates(JSON.parse(await fs.readFile(beforePath, "utf8")) as Catalog).map((book) => [book.id, book]));
  const after = goldCandidates(JSON.parse(await fs.readFile(afterPath, "utf8")) as Catalog);
  const sample = JSON.parse(await fs.readFile(samplePath, "utf8")) as { seed: string; generatedAt: string; items: GoldItem[] };
  if (sample.items.some((item) => item.split === "review")) throw new Error("Review items are already in the sample.");
  const inSample = new Set(sample.items.map((item) => item.bookId));
  const changes = after
    .filter((book) => book.bookType === "nonfiction" && !inSample.has(book.id))
    .flatMap((book) => {
      const old = before.get(book.id);
      return old && old.primarySubject !== book.primarySubject ? [{ before: old, after: book }] : [];
    });
  const nonfiction = after.filter((book) => book.bookType === "nonfiction").length;
  console.log(`${changes.length} of ${nonfiction} nonfiction books with summaries changed primary subject.`);
  const picked = pickReviewChanges(changes, REVIEW_COUNT);
  const start = sample.items.length;
  const items: GoldItem[] = picked.map(({ kind, change }, index) => ({
    key: `item-${String(start + index + 1).padStart(3, "0")}`,
    bookId: change.after.id,
    title: change.after.title,
    authors: change.after.authors,
    year: change.after.year,
    bookType: "nonfiction",
    summary: change.after.summary,
    thumbnailUrl: change.after.thumbnailUrl,
    awards: change.after.awards,
    stratum: `nonfiction:review:${kind}`,
    split: "review",
    current: { primarySubject: change.before.primarySubject, secondarySubjects: change.before.secondarySubjects, confidence: change.before.confidence },
    rerun: { primarySubject: change.after.primarySubject, secondarySubjects: change.after.secondarySubjects, confidence: change.after.confidence },
  }));
  await fs.writeFile(samplePath, `${JSON.stringify({ ...sample, items: [...sample.items, ...items] }, null, 2)}\n`);
  await fs.writeFile(focusPath, `${JSON.stringify({
    notes: "Items the labelling page shows first. Third focus round (December 2026): nonfiction books whose primary subject changed in the rerun, spread across the most common kinds of change, labelled blind to check the rerun. Open the page with ?all to see the whole sample.",
    keys: items.map((item) => item.key),
  }, null, 2)}\n`);
  for (const item of items) console.log(`  ${item.key} ${item.title.slice(0, 50)}: ${item.stratum.replace("nonfiction:review:", "")}`);
}

async function score() {
  const sample = JSON.parse(await fs.readFile(samplePath, "utf8")) as { items: Array<GoldItem & { rerun?: GoldItem["current"] }> };
  const labels = (JSON.parse(await fs.readFile(labelsPath, "utf8")) as { labels: Record<string, { primary: string | null; bookType?: string }> }).labels;
  const after = new Map(goldCandidates(JSON.parse(await fs.readFile(afterPath, "utf8")) as Catalog).map((book) => [book.id, book]));
  const groups = {
    "Rerun review items": sample.items.filter((item) => item.split === "review"),
    "Earlier nonfiction labels": sample.items.filter((item) => item.bookType === "nonfiction" && item.split !== "review" && item.split !== "repeat"),
  };
  for (const [name, items] of Object.entries(groups)) {
    const scored = items.filter((item) => labels[item.key]?.primary && labels[item.key].primary !== "Can't tell" && !labels[item.key].bookType);
    const oldRight = scored.filter((item) => item.current.primarySubject === labels[item.key].primary).length;
    const newRight = scored.filter((item) => (item.rerun?.primarySubject ?? after.get(item.bookId)?.primarySubject) === labels[item.key].primary).length;
    console.log(`${name} (${scored.length} labelled): old primary matched ${oldRight}, new primary matched ${newRight}.`);
    for (const item of scored) {
      const next = item.rerun?.primarySubject ?? after.get(item.bookId)?.primarySubject;
      console.log(`  ${item.key} ${item.title.slice(0, 44)}: you ${labels[item.key].primary} | old ${item.current.primarySubject} | new ${next}`);
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  (process.argv.includes("--score") ? score() : queue()).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
