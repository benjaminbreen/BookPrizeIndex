/**
 * Scores the fiction subject prompt (scripts/fiction-subject-prompt.ts) against
 * the hand labels in sources/gold/subject-labels.json.
 *
 * Classifies every fiction book in the gold sample with the draft subjects and
 * tags (sources/gold/fiction-subjects.draft.json), then reports agreement on the
 * tuning labels in detail and on the held-out labels as totals only, so prompt
 * changes are not fitted to the held-out books. Answers are cached by prompt,
 * book text and model, so rerunning an unchanged prompt costs nothing.
 *
 * Also lists the unlabelled sample books the model was least sure about, as
 * candidates for more hand labels.
 *
 *   npm run gold:eval
 *   npm run gold:eval -- --show-holdout     # only for the final check
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DEFAULT_REASONING_MODEL, LLM_PRICING, type LlmModelId } from "../lib/llm-models";
import type { Book, PublicData } from "../lib/types";
import {
  cleanFictionClassification,
  fictionResponseFormat,
  fictionSystemPrompt,
  fictionUserContent,
  requestFictionClassification,
  type FictionClassification,
  type FictionExample,
  type FictionOption,
} from "./fiction-subject-prompt";
import { awardsByBook, classificationText } from "./subject-classification-input";
import { labelsPath, samplePath, type GoldItem } from "./subject-gold-sample";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const catalogPath = path.join(root, "data", "cache", "catalog.full.generated.json");
const draftPath = path.join(root, "sources", "gold", "fiction-subjects.draft.json");
const cachePath = path.join(root, "data", "cache", "subject-gold-eval.cache.json");
const reportPath = path.join(root, "data", "reports", "ci-artifacts", "subject-gold-eval.json");

/** Every scorable fiction label, as worked examples for the production classifier. */
export async function readGoldFictionExamples(): Promise<FictionExample[]> {
  const sample = await fs.readFile(samplePath, "utf8").then((text) => JSON.parse(text) as { items: GoldItem[] }).catch(() => undefined);
  const labels = await fs.readFile(labelsPath, "utf8").then((text) => (JSON.parse(text) as { labels: Record<string, GoldLabel> }).labels).catch(() => undefined);
  if (!sample || !labels) return [];
  return sample.items
    .filter((item) => item.bookType === "fiction" && item.split !== "repeat" && isScorable(labels[item.key]))
    .map((item) => ({ title: item.title, authors: item.authors, year: item.year, primary: labels[item.key].primary as string, secondary: labels[item.key].secondary ?? [], tags: labels[item.key].tags ?? [] }));
}

export type GoldLabel = {
  primary: string | null;
  secondary?: string[];
  tags?: string[];
  bookType?: string;
};

export type ScoredRow = { key: string; title: string; split: string; gold: GoldLabel; model: FictionClassification };

/** Labels that can be scored: a real primary pick, and the book type left as fiction. */
export function isScorable(label: GoldLabel | undefined): label is GoldLabel & { primary: string } {
  return Boolean(label?.primary && label.primary !== "Can't tell" && (!label.bookType || label.bookType === "fiction"));
}

/**
 * Strict: same primary. Swapped: the model's primary is one of the labeller's
 * secondaries and the labeller's primary is one of the model's. Genre pages list
 * primary and secondary subjects, so precision and recall are also given on
 * each book's full set of genres.
 */
export function scoreRows(rows: ScoredRow[]) {
  let strict = 0;
  let swapped = 0;
  let tp = 0;
  let fp = 0;
  let fn = 0;
  const perGenre = new Map<string, { tp: number; fp: number; fn: number }>();
  const bump = (genre: string, field: "tp" | "fp" | "fn") => {
    const current = perGenre.get(genre) ?? { tp: 0, fp: 0, fn: 0 };
    current[field] += 1;
    perGenre.set(genre, current);
  };
  for (const row of rows) {
    const goldPrimary = row.gold.primary as string;
    const goldSet = new Set([goldPrimary, ...(row.gold.secondary ?? [])]);
    const modelSet = new Set([row.model.primarySubject, ...row.model.secondarySubjects]);
    if (row.model.primarySubject === goldPrimary) strict += 1;
    else if (row.gold.secondary?.includes(row.model.primarySubject) && row.model.secondarySubjects.includes(goldPrimary)) swapped += 1;
    for (const genre of modelSet) {
      if (goldSet.has(genre)) { tp += 1; bump(genre, "tp"); } else { fp += 1; bump(genre, "fp"); }
    }
    for (const genre of goldSet) if (!modelSet.has(genre)) { fn += 1; bump(genre, "fn"); }
  }
  const ratio = (a: number, b: number) => (b ? Number((a / b).toFixed(3)) : null);
  return {
    books: rows.length,
    strictPrimary: ratio(strict, rows.length),
    primaryOrSwapped: ratio(strict + swapped, rows.length),
    genrePrecision: ratio(tp, tp + fp),
    genreRecall: ratio(tp, tp + fn),
    perGenre: Object.fromEntries([...perGenre.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([genre, c]) => [genre, { ...c, precision: ratio(c.tp, c.tp + c.fp), recall: ratio(c.tp, c.tp + c.fn) }])),
  };
}

async function main() {
  const args = process.argv.slice(2);
  const value = (name: string) => {
    const index = args.indexOf(`--${name}`);
    return index === -1 ? undefined : args[index + 1];
  };
  const model = (value("model") ?? DEFAULT_REASONING_MODEL) as LlmModelId;
  const budgetUsd = Number(value("budget-usd") ?? 2);
  const showHoldout = args.includes("--show-holdout");
  // Puts the tuning labels in the prompt as worked examples. Tuning scores then
  // mean little (the answers are in the prompt); judge by the held-out labels.
  const useAnchors = args.includes("--anchors");
  if (!LLM_PRICING[model]) throw new Error(`No pricing recorded for ${model} in lib/llm-models.ts.`);
  await loadEnvLocal();
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is required. Set it in .env.local.");

  const sample = JSON.parse(await fs.readFile(samplePath, "utf8")) as { items: GoldItem[] };
  const labels = (JSON.parse(await fs.readFile(labelsPath, "utf8")) as { labels: Record<string, GoldLabel> }).labels;
  const draft = JSON.parse(await fs.readFile(draftPath, "utf8")) as { subjects: FictionOption[]; tags: FictionOption[] };
  const catalog = JSON.parse(await fs.readFile(catalogPath, "utf8")) as PublicData;
  const booksById = new Map<string, Book>(catalog.books.map((book) => [book.id, book]));
  const awardText = awardsByBook(catalog.appearances, catalog.awards);
  const cache = JSON.parse(await fs.readFile(cachePath, "utf8").catch(() => "{}")) as Record<string, FictionClassification>;

  const anchors: FictionExample[] = useAnchors
    ? sample.items
        .filter((item) => item.bookType === "fiction" && item.split === "tune" && isScorable(labels[item.key]))
        .map((item) => ({ title: item.title, authors: item.authors, year: item.year, primary: labels[item.key].primary as string, secondary: labels[item.key].secondary ?? [], tags: labels[item.key].tags ?? [] }))
    : [];
  const systemPrompt = fictionSystemPrompt(anchors);
  const format = fictionResponseFormat(draft.subjects, draft.tags);
  const items = sample.items.filter((item) => item.bookType === "fiction" && item.split !== "repeat");
  const answers = new Map<string, FictionClassification>();
  let spend = 0;
  let called = 0;

  const queue = [...items];
  const worker = async () => {
    for (let item = queue.shift(); item; item = queue.shift()) {
      const book = booksById.get(item.bookId);
      if (!book) { console.warn(`Not in catalog: ${item.bookId}`); continue; }
      const userContent = fictionUserContent(classificationText(book, awardText.get(book.id) ?? ""), draft.subjects, draft.tags);
      const cacheKey = createHash("sha256").update(JSON.stringify([model, systemPrompt, userContent, format])).digest("hex");
      if (cache[cacheKey]) { answers.set(item.key, cache[cacheKey]); continue; }
      if (spend >= budgetUsd) throw new Error(`Stopped at the $${budgetUsd} budget.`);
      const answer = await requestFictionClassification(model, systemPrompt, userContent, format);
      spend += answer.cost;
      called += 1;
      const cleaned = cleanFictionClassification(answer.result, draft.subjects, draft.tags);
      cache[cacheKey] = cleaned;
      answers.set(item.key, cleaned);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  await fs.writeFile(cachePath, `${JSON.stringify(cache)}\n`);

  const rowsFor = (split: string) => items
    .filter((item) => item.split === split && isScorable(labels[item.key]) && answers.has(item.key))
    .map((item) => ({ key: item.key, title: item.title, split, gold: labels[item.key], model: answers.get(item.key)! }));
  const tune = rowsFor("tune");
  const holdout = rowsFor("holdout");
  const unlabelled = items
    .filter((item) => !labels[item.key] && answers.has(item.key))
    .map((item) => ({ key: item.key, title: item.title, model: answers.get(item.key)! }));

  await fs.mkdir(path.dirname(reportPath), { recursive: true });
  await fs.writeFile(reportPath, `${JSON.stringify({ generatedAt: new Date().toISOString(), model, tune: scoreRows(tune), holdout: scoreRows(holdout), rows: [...tune, ...holdout], unlabelled }, null, 2)}\n`);

  if (useAnchors) console.log(`Prompt includes ${anchors.length} tuning labels as examples; judge by the held-out score.`);
  console.log(`${model}: ${called} new calls, $${spend.toFixed(3)}; ${answers.size - called} from cache.`);
  console.log("\nTuning labels:", JSON.stringify(scoreRows(tune), null, 1));
  const holdoutScore = scoreRows(holdout);
  console.log(`\nHeld-out labels (${holdout.length}): strict ${holdoutScore.strictPrimary}, with swaps ${holdoutScore.primaryOrSwapped}, genre precision ${holdoutScore.genrePrecision}, recall ${holdoutScore.genreRecall}`);
  const repeats = sample.items.filter((item) => item.split === "repeat" && item.repeatOf && labels[item.key] && labels[item.repeatOf]);
  const sameRepeat = repeats.filter((item) => labels[item.key].primary === labels[item.repeatOf!].primary).length;
  console.log(`Labeller consistency on repeats: ${sameRepeat} of ${repeats.length} gave the same primary both times.`);
  const show = showHoldout ? [...tune, ...holdout] : tune;
  console.log(`\nDisagreements on ${showHoldout ? "all" : "tuning"} labels:`);
  for (const row of show.filter((r) => r.model.primarySubject !== r.gold.primary)) {
    console.log(`  ${row.key} ${row.title}\n    you:   ${row.gold.primary} + [${(row.gold.secondary ?? []).join(", ")}]\n    model: ${row.model.primarySubject} + [${row.model.secondarySubjects.join(", ")}] (${row.model.confidence}) ${row.model.rationale}`);
  }
  console.log(`\nUnlabelled sample books, least certain first:`);
  const rank = (c: string) => (c === "low" ? 0 : c === "medium" ? 1 : 2);
  for (const row of [...unlabelled].sort((a, b) => rank(a.model.confidence) - rank(b.model.confidence)).slice(0, 15)) {
    console.log(`  ${row.key} ${row.title}: ${row.model.primarySubject} + [${row.model.secondarySubjects.join(", ")}] tags [${row.model.tags.join(", ")}] (${row.model.confidence})`);
  }
}

async function loadEnvLocal() {
  for (const filename of [".env.local", ".env"]) {
    const content = await fs.readFile(path.join(root, filename), "utf8").catch(() => "");
    for (const line of content.split(/\r?\n/)) {
      const match = line.trim().match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2].trim().replace(/^['"]|['"]$/g, "");
    }
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
