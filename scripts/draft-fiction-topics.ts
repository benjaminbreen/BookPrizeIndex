/**
 * Drafts a topic list built for fiction, to replace the nonfiction topic list
 * that fiction currently borrows (which gives novels topics like "Indigenous
 * History" or "Literature & Writers").
 *
 * 1. Takes a sample of fiction books with summaries, spread across genres.
 * 2. Asks the model, book by book, for the themes each story is centrally about,
 *    in its own words, with no list to choose from.
 * 3. Asks the model once to group the most frequent themes into 30-40 browsable
 *    topics, each with a definition and the themes it absorbs.
 * 4. Counts how many sampled books each draft topic would cover.
 *
 * Writes sources/gold/fiction-topics.draft.json for the editor to revise by hand.
 * Nothing is reclassified until the list is settled.
 *
 *   npx tsx scripts/draft-fiction-topics.ts --dry-run
 *   npx tsx scripts/draft-fiction-topics.ts --budget-usd 1
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DEFAULT_REASONING_MODEL, llmCostUsd, QUERY_REASONING_EFFORT, type LlmModelId, type ReasoningEffort } from "../lib/llm-models";
import type { Book, PublicData } from "../lib/types";
import { seededRandom } from "./subject-gold-sample";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const catalogPath = path.join(root, "data", "cache", "catalog.full.generated.json");
const cachePath = path.join(root, "data", "cache", "fiction-themes.cache.json");
const outputPath = path.join(root, "sources", "gold", "fiction-topics.draft.json");
const SAMPLE_SIZE = 300;
const MIN_SUMMARY_CHARS = 150;
const MAX_THEMES_FOR_GROUPING = 700;

const THEME_PROMPT = [
  "You read the summary of a prize-recognized novel or story collection and say what the story is centrally about.",
  "Give three to five themes as short reader-facing phrases of two to four words, such as 'grief and mourning', 'mothers and daughters', 'colonial India', 'immigrant life', 'coming of age', 'religious faith'.",
  "Include the setting when the place or period matters to the story. Do not give genres or forms (historical novel, thriller, short stories, satire), and do not describe the writing style.",
  "Use only the supplied summary. Return JSON only.",
].join("\n");

const GROUP_PROMPT = [
  "You design the topic list for browsing prize-recognized fiction on a book prize index.",
  "You are given themes that a model wrote for a sample of novels, with how many books each was given to.",
  "Group them into 30 to 40 topics a reader would browse by. Each topic needs a short name in the index's style ('Family & Inheritance', 'War & Its Aftermath'), a one-sentence definition, and the list of supplied themes it absorbs.",
  "Topics describe what stories are about: relationships, life stages, conflicts, social worlds, beliefs, and settings. Settings should be regional or historical ('Set in South Asia', 'Colonial & Postcolonial Worlds') and only where many books share them.",
  "Do not make topics for genres or forms (literary, historical, speculative, crime, horror, comic, war fiction, family saga, short stories), or for autofiction, magical realism, nature writing, or westerns: those are handled elsewhere.",
  "Every topic should cover at least eight sampled books. Prefer distinct topics over near-duplicates. Return JSON only.",
].join("\n");

type ThemeAnswer = { themes: string[] };
type DraftTopic = { name: string; description: string; themes: string[] };

function parseArgs() {
  const args = process.argv.slice(2);
  const value = (name: string) => {
    const index = args.indexOf(`--${name}`);
    return index === -1 ? undefined : args[index + 1];
  };
  return {
    dryRun: args.includes("--dry-run"),
    budgetUsd: Number(value("budget-usd") ?? 1),
    model: (value("model") ?? DEFAULT_REASONING_MODEL) as LlmModelId,
  };
}

/** Spreads the sample across primary subjects in proportion, with at least ten from each. */
export function sampleFictionForThemes(books: Book[], size: number, seed = "fiction-topics-2026-12") {
  const random = seededRandom(seed);
  const bySubject = new Map<string, Book[]>();
  for (const book of books) bySubject.set(book.primarySubject ?? "", [...(bySubject.get(book.primarySubject ?? "") ?? []), book]);
  const picked: Book[] = [];
  for (const [, group] of [...bySubject.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const take = Math.min(group.length, Math.max(10, Math.round((size * group.length) / books.length)));
    const shuffled = group.map((book) => ({ book, order: random() })).sort((a, b) => a.order - b.order).map(({ book }) => book);
    picked.push(...shuffled.slice(0, take));
  }
  return picked;
}

export function normalizeTheme(theme: string) {
  return theme.toLowerCase().replace(/[^a-z0-9&' -]+/g, " ").replace(/\s+/g, " ").trim();
}

async function callModel<T>(model: LlmModelId, system: string, user: string, schema: object, reasoning?: ReasoningEffort) {
  const effort = reasoning ?? QUERY_REASONING_EFFORT[model];
  for (let attempt = 1; ; attempt++) {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify({
        model,
        ...(effort ? { reasoning: { effort } } : {}),
        input: [{ role: "system", content: system }, { role: "user", content: user }],
        text: { format: { type: "json_schema", name: "answer", strict: true, schema } },
      }),
    });
    if (response.ok) {
      const json = (await response.json()) as { output_text?: string; output?: Array<{ content?: Array<{ text?: string }> }>; usage?: { input_tokens?: number; output_tokens?: number } };
      const text = json.output_text ?? json.output?.flatMap((item) => item.content ?? []).map((item) => item.text ?? "").join("") ?? "";
      return { result: JSON.parse(text) as T, cost: llmCostUsd(model, json.usage?.input_tokens ?? 0, json.usage?.output_tokens ?? 0) };
    }
    if (attempt >= 4 || (response.status !== 429 && response.status < 500)) throw new Error(`OpenAI ${response.status}: ${(await response.text()).slice(0, 300)}`);
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
  }
}

async function main() {
  const args = parseArgs();
  await loadEnvLocal();
  const catalog = JSON.parse(await fs.readFile(catalogPath, "utf8")) as PublicData;
  const fiction = catalog.books.filter((book) => book.bookType === "fiction" && (book.summary ?? "").trim().length >= MIN_SUMMARY_CHARS);
  const sample = sampleFictionForThemes(fiction, SAMPLE_SIZE);
  console.log(`Sampled ${sample.length} of ${fiction.length} fiction books with summaries; one theme call each plus one grouping call with ${args.model}.`);
  if (args.dryRun) return;
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is required. Set it in .env.local.");

  const cache = JSON.parse(await fs.readFile(cachePath, "utf8").catch(() => "{}")) as Record<string, string[]>;
  let spend = 0;
  const queue = [...sample];
  const themeSchema = { type: "object", additionalProperties: false, properties: { themes: { type: "array", items: { type: "string" }, maxItems: 5 } }, required: ["themes"] };
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let book = queue.shift(); book; book = queue.shift()) {
      if (cache[book.id]) continue;
      if (spend >= args.budgetUsd) throw new Error(`Stopped at the $${args.budgetUsd} budget.`);
      const user = `Title: ${book.title}\nAuthors: ${book.authors.map((author) => author.name).join(", ")}\nSummary: ${(book.summary ?? "").slice(0, 1800)}`;
      const answer = await callModel<ThemeAnswer>(args.model, THEME_PROMPT, user, themeSchema);
      spend += answer.cost;
      cache[book.id] = answer.result.themes.map(normalizeTheme).filter(Boolean);
    }
  }));
  await fs.writeFile(cachePath, `${JSON.stringify(cache)}\n`);

  const counts = new Map<string, number>();
  for (const book of sample) for (const theme of new Set(cache[book.id] ?? [])) counts.set(theme, (counts.get(theme) ?? 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, MAX_THEMES_FOR_GROUPING);
  const groupSchema = {
    type: "object",
    additionalProperties: false,
    properties: {
      topics: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: { name: { type: "string" }, description: { type: "string" }, themes: { type: "array", items: { type: "string" } } },
          required: ["name", "description", "themes"],
        },
      },
    },
    required: ["topics"],
  };
  const grouped = await callModel<{ topics: DraftTopic[] }>(args.model, GROUP_PROMPT, JSON.stringify(ranked.map(([theme, count]) => ({ theme, books: count }))), groupSchema, "medium");
  spend += grouped.cost;

  const topics = grouped.result.topics.map((topic) => {
    const absorbed = new Set(topic.themes.map(normalizeTheme));
    const books = sample.filter((book) => (cache[book.id] ?? []).some((theme) => absorbed.has(theme)));
    return {
      name: topic.name,
      description: topic.description,
      sampleBooks: books.length,
      examples: books.slice(0, 6).map((book) => `${book.title} (${book.authors[0]?.name ?? "unknown"})`),
      themes: topic.themes,
    };
  }).sort((a, b) => b.sampleBooks - a.sampleBooks);
  const covered = new Set(sample.filter((book) => topics.some((topic) => (cache[book.id] ?? []).some((theme) => topic.themes.map(normalizeTheme).includes(theme)))).map((book) => book.id));

  await fs.writeFile(outputPath, `${JSON.stringify({
    notes: "Draft fiction topic list (December 2026), grouped from themes a model wrote for a sample of fiction summaries. For the editor to revise: rename, merge, split, or drop topics and rewrite definitions. sampleBooks counts how many sampled books would get each topic. Nothing is reclassified until this list is settled.",
    model: args.model,
    sampleSize: sample.length,
    sampleBooksCovered: covered.size,
    topics,
  }, null, 2)}\n`);
  console.log(`Drafted ${topics.length} topics covering ${covered.size} of ${sample.length} sampled books; spend $${spend.toFixed(3)}.`);
  for (const topic of topics) console.log(`  ${String(topic.sampleBooks).padStart(3)}  ${topic.name}: ${topic.description}`);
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
