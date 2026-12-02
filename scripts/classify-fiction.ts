/**
 * Topics and reading-experience traits for fiction, from the catalog summary.
 *
 * The nonfiction passes (scripts/classify-topics.ts, scripts/classify-reader-traits.ts)
 * rely on keyword rules and titles that name their subject. Novels rarely do,
 * and words like "memoir" or "investigation" mean something else in a plot
 * summary. So this pass gives the model each fiction book's summary and asks,
 * in one call, which themes the story is about and what reading it is like.
 * Books without a summary are skipped rather than classified from the model's
 * own knowledge of the title.
 *
 * Genre (literary, historical, speculative, crime, short stories) is a subject,
 * set by `npm run subjects:classify`, not a topic.
 *
 * Writes fiction entries into sources/enrichment/topics.generated.json and
 * sources/enrichment/reader-traits.generated.json. The nonfiction passes leave
 * those entries alone.
 *
 *   npx tsx scripts/classify-fiction.ts --dry-run
 *   npx tsx scripts/classify-fiction.ts --budget-usd 1
 *
 * Topics are the fiction themes and settings in sources/topics.json (bookType
 * "fiction"). --topics <file> reads a draft list instead
 * ({ topics: [{ name, kind: "theme" | "setting", description }] }). --preview <file> writes the answers
 * to that file and leaves the generated enrichment files alone.
 */
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { effectiveBookType } from "../lib/book-type";
import { DEFAULT_REASONING_MODEL, LLM_PRICING, llmCostUsd } from "../lib/llm-models";
import type { Book, BookReaderProfile, TopicDefinition } from "../lib/types";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const catalogPath = path.join(root, "data", "cache", "catalog.full.generated.json");
const topicsPath = path.join(root, "sources", "topics.json");
const traitsPath = path.join(root, "sources", "reader-traits.json");
const topicsOutputPath = path.join(root, "sources", "enrichment", "topics.generated.json");
const traitsOutputPath = path.join(root, "sources", "enrichment", "reader-traits.generated.json");

const TOPIC_METHOD = "llm-fiction";
const PROFILE_METHOD = "llm_fiction_summary_v1";
const MIN_SUMMARY_CHARS = 150;

/** Topics that describe a nonfiction form or method rather than what a story is about. */
export const NONFICTION_ONLY_TOPICS = new Set([
  "Political Biography",
  "Presidential Biography",
  "Military Biography",
  "Literary Biography",
  "Artistic Biography",
  "Scientific Biography",
  "Business Biography",
  "Religious Biography",
  "Sports Biography",
  "Activist Biography",
  "Family Biography",
  "Group Biography",
  "Intellectual Biography",
  "Biography & Public Lives",
  "Memoir & Personal History",
  "Archives, Museums & Historical Method",
  "Essays & Cultural Criticism",
  "Constitutional History",
  "Public Health Systems",
  "Money, Markets & Economic Policy",
]);

/** Reader traits that describe fiction. The rest of sources/reader-traits.json is nonfiction method. */
export const FICTION_TRAITS = new Set([
  "humorous",
  "suspenseful",
  "dark",
  "sweeping",
  "intimate",
  "romantic",
  "character_driven",
  "literary",
  "experimental",
  "accessible",
]);

/** A fiction topic: a theme (what the story is about), a setting (where it happens), or a period (when). */
export type FictionTopic = { name: string; kind: "theme" | "setting" | "period"; description: string };
export const MAX_FICTION_THEMES = 3;
export const MAX_FICTION_SETTINGS = 2;
/**
 * Periods have their own slot. When they shared the setting slots, places
 * crowded them out (61 Second World War novels where summaries suggested ~160).
 */
export const MAX_FICTION_PERIODS = 1;

const THEMES_AND_SETTINGS_PROMPT = [
  "You describe a novel or story collection for a book search index, using a fixed list of themes, a fixed list of settings, and a fixed list of reading traits.",
  "Use only the supplied summary and catalog fields. Do not use outside knowledge of the book.",
  `Themes: choose what the story is centrally about. A passing mention is not enough. Choose up to ${MAX_FICTION_THEMES}, most central first, or none if nothing fits.`,
  "Place: before choosing settings, write where and when the story is set as the summary states it, in a few words ('postwar Provincetown, Massachusetts'), or 'not stated'.",
  `Settings: choose up to ${MAX_FICTION_SETTINGS} that match that place, only when the place or period matters to the story, not merely because the characters live there. Most American stories outside the South get no setting. Choose none when the place is not stated or no setting on the list matches it.`,
  "Era: before choosing periods, write when the story is set as the summary states it, in a few words ('the trenches of 1916', 'a Georgia cotton plantation in the 1850s', 'the present day'), or 'not stated'.",
  `Periods: choose up to ${MAX_FICTION_PERIODS} that match that era whenever the story is set in it, even partly, or its characters live with its direct aftermath (a Holocaust survivor, the descendants of enslaved people). Periods are separate from places and from themes: a novel set in occupied France gets Set in Europe & Russia and Second World War & the Holocaust, and a war novel can have both War & Its Aftermath and its war's period.`,
  "Do not repeat the book's genre as a theme: a war novel needs War & Its Aftermath only when the war's effect on lives is central, and a crime novel needs Crime & Justice only when guilt, punishment, or justice is.",
  "Traits: choose the reading experience the summary supports. Mark a trait strong only when the summary makes it plain, for example a summary that calls the book hilarious or a thriller. Choose at most four traits, or none.",
  "Audience: broad for genre fiction, page-turners, and books framed for a wide readership; literary for literary fiction.",
  "Return JSON only.",
].join("\n");

const SYSTEM_PROMPT = [
  "You describe a novel or story collection for a book search index, using a fixed topic list and a fixed list of reading traits.",
  "Use only the supplied summary and catalog fields. Do not use outside knowledge of the book.",
  "Topics: choose what the story is centrally about, such as its historical setting, the conflicts it turns on, and the lives it follows. A passing mention is not enough. Choose one to four, most central first, or none if nothing fits.",
  "Regional topics such as Europe & Russia or Asia & the Pacific apply when the story is set there and the place matters to it.",
  "Traits: choose the reading experience the summary supports. Mark a trait strong only when the summary makes it plain, for example a summary that calls the book hilarious or a thriller. Choose at most four traits, or none.",
  "Audience: broad for genre fiction, page-turners, and books framed for a wide readership; literary for literary fiction.",
  "Return JSON only.",
].join("\n");

type Args = {
  dryRun: boolean;
  budgetUsd: number;
  model: string;
  limit?: number;
  force: boolean;
  concurrency: number;
  bookIds?: Set<string>;
  topicsFile?: string;
  preview?: string;
};

type ModelAnswer = {
  topics?: string[];
  themes?: string[];
  settings?: string[];
  periods?: string[];
  traits: Array<{ id: string; strength: "strong" | "present" }>;
  audience: "broad" | "literary";
  confidence: "high" | "medium" | "low";
  rationale: string;
};

type FictionTopicPatch = {
  primaryTopic?: string;
  topics: string[];
  confidence: "high" | "medium" | "low";
  method: typeof TOPIC_METHOD;
  model: string;
  reviewStatus: "generated";
  rationale?: string;
  inputHash: string;
};

type JsonFile = { generatedAt?: string | null; notes?: string; books: Record<string, unknown>; [key: string]: unknown };

function parseArgs(argv = process.argv.slice(2)): Args {
  const value = (name: string) => {
    const index = argv.indexOf(`--${name}`);
    return index >= 0 ? argv[index + 1] : undefined;
  };
  const ids = value("book-ids");
  const model = value("model") ?? DEFAULT_REASONING_MODEL;
  if (!LLM_PRICING[model]) throw new Error(`No pricing recorded for model ${model}; add it to lib/llm-models.ts.`);
  return {
    dryRun: argv.includes("--dry-run"),
    budgetUsd: Number(value("budget-usd") ?? 1),
    model,
    limit: value("limit") ? Number(value("limit")) : undefined,
    force: argv.includes("--force"),
    concurrency: Math.max(1, Number(value("concurrency") ?? 8)),
    bookIds: ids ? new Set(ids.split(",").map((id) => id.trim()).filter(Boolean)) : undefined,
    topicsFile: value("topics"),
    preview: value("preview"),
  };
}

export function fictionClassificationText(book: Pick<Book, "title" | "authors" | "publicationYear" | "primarySubject" | "summary">) {
  return [
    `Title: ${book.title}`,
    `Authors: ${book.authors.map((author) => author.name).join(", ")}`,
    book.publicationYear ? `Publication year: ${book.publicationYear}` : "",
    book.primarySubject ? `Genre: ${book.primarySubject}` : "",
    `Summary: ${(book.summary ?? "").slice(0, 2000)}`,
  ].filter(Boolean).join("\n");
}

/** Keeps only allowed topics, in order, without repeats, at most four (or `max`). */
export function cleanFictionTopics(topics: string[], allowed: Set<string>, max = 4) {
  return [...new Set(topics.filter((topic) => allowed.has(topic)))].slice(0, max);
}

/** Themes first, then settings, then periods, each capped, as one topic list. */
export function themesAndSettings(answer: Pick<ModelAnswer, "themes" | "settings" | "periods">, topics: FictionTopic[]) {
  const names = (kind: FictionTopic["kind"]) => new Set(topics.filter((topic) => topic.kind === kind).map((topic) => topic.name));
  return [
    ...cleanFictionTopics(answer.themes ?? [], names("theme"), MAX_FICTION_THEMES),
    ...cleanFictionTopics(answer.settings ?? [], names("setting"), MAX_FICTION_SETTINGS),
    ...cleanFictionTopics(answer.periods ?? [], names("period"), MAX_FICTION_PERIODS),
  ];
}

/**
 * Turns the model's trait choices into the reader profile shape the nonfiction
 * pass produces, so search reads both the same way. Fiction is narrative by
 * nature and never scholarly; accessibility follows the "accessible" trait.
 */
export function fictionReaderProfile(answer: Pick<ModelAnswer, "traits" | "audience">): BookReaderProfile {
  const seen = new Set<string>();
  const traits = answer.traits
    .filter((trait) => FICTION_TRAITS.has(trait.id) && !seen.has(trait.id) && seen.add(trait.id))
    .slice(0, 4)
    .map((trait) => ({
      id: trait.id,
      score: trait.strength === "strong" ? 0.85 : 0.5,
      confidence: trait.strength === "strong" ? ("high" as const) : ("medium" as const),
      evidence: ["model reading of the catalog summary"],
    }));
  const accessible = traits.find((trait) => trait.id === "accessible");
  return {
    readerLevel: answer.audience === "broad" ? "popular" : "crossover",
    narrativeScore: 0.9,
    accessibilityScore: accessible ? accessible.score : answer.audience === "broad" ? 0.6 : 0.45,
    scholarlyScore: 0,
    traits,
    method: PROFILE_METHOD,
  };
}

async function main() {
  await loadEnvLocal();
  const args = parseArgs();
  const catalog = JSON.parse(await fs.readFile(catalogPath, "utf8")) as { books: Book[] };
  const allTopics = JSON.parse(await fs.readFile(topicsPath, "utf8")) as TopicDefinition[];
  const registryFictionTopics = allTopics
    .filter((topic) => topic.bookType === "fiction" && topic.kind)
    .map((topic) => ({ name: topic.name, kind: topic.kind!, description: topic.description }));
  // The fiction topics in sources/topics.json, or a draft list passed with --topics.
  // Without either, the older behaviour: the nonfiction list minus nonfiction-only topics.
  const fictionTopics = args.topicsFile
    ? (JSON.parse(await fs.readFile(path.resolve(root, args.topicsFile), "utf8")) as { topics: FictionTopic[] }).topics
    : registryFictionTopics.length ? registryFictionTopics : undefined;
  const topicDefinitions = fictionTopics ?? allTopics.filter((topic) => !NONFICTION_ONLY_TOPICS.has(topic.name));
  const traitDefinitions = (JSON.parse(await fs.readFile(traitsPath, "utf8")) as Array<{ id: string; description: string }>)
    .filter((trait) => FICTION_TRAITS.has(trait.id));
  const allowedTopics = new Set(topicDefinitions.map((topic) => topic.name));
  const topicsFile = await readJson(topicsOutputPath);
  const traitsFile = await readJson(traitsOutputPath);
  const instructions = [
    fictionTopics ? THEMES_AND_SETTINGS_PROMPT : SYSTEM_PROMPT,
    "",
    ...(fictionTopics
      ? [
          "Themes:",
          ...fictionTopics.filter((topic) => topic.kind === "theme").map((topic) => `${topic.name}: ${topic.description}`),
          "",
          "Settings:",
          ...fictionTopics.filter((topic) => topic.kind === "setting").map((topic) => `${topic.name}: ${topic.description}`),
          "",
          "Periods:",
          ...fictionTopics.filter((topic) => topic.kind === "period").map((topic) => `${topic.name}: ${topic.description}`),
        ]
      : ["Topics:", ...topicDefinitions.map((topic) => `${topic.name}: ${topic.description}`)]),
    "",
    "Traits:",
    ...traitDefinitions.map((trait) => `${trait.id}: ${trait.description}`),
  ].join("\n");

  const fiction = catalog.books.filter((book) => effectiveBookType(book.bookType) === "fiction");
  const withSummary = fiction.filter((book) => (book.summary?.length ?? 0) >= MIN_SUMMARY_CHARS);
  const queue = withSummary
    .filter((book) => !args.bookIds || args.bookIds.has(book.id))
    .map((book) => ({ book, text: fictionClassificationText(book) }))
    .map((item) => ({ ...item, inputHash: hash(`${args.model}\n${instructions}\n${item.text}`) }))
    .filter(({ book, inputHash }) => {
      if (args.force || args.preview) return true;
      const topicPatch = topicsFile.books[book.id] as Partial<FictionTopicPatch> | undefined;
      const profile = (traitsFile.books[book.id] as { readerProfile?: BookReaderProfile } | undefined)?.readerProfile;
      return topicPatch?.inputHash !== inputHash || profile?.method !== PROFILE_METHOD;
    })
    .slice(0, args.limit ?? Number.POSITIVE_INFINITY);

  const promptTokens = estimateTokens(instructions);
  const estimatedUsd = queue.reduce((sum, item) => sum + llmCostUsd(args.model, promptTokens + estimateTokens(item.text), 160), 0);
  console.log(`Fiction books: ${fiction.length}; with a usable summary: ${withSummary.length}; to classify: ${queue.length}.`);
  console.log(`Estimated cost with ${args.model}: $${estimatedUsd.toFixed(4)} (budget $${args.budgetUsd}).`);
  if (args.dryRun || !queue.length) return;
  if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is required.");

  const schema = {
    type: "object",
    additionalProperties: false,
    properties: {
      ...(fictionTopics
        ? {
            themes: { type: "array", items: { type: "string", enum: fictionTopics.filter((topic) => topic.kind === "theme").map((topic) => topic.name) }, maxItems: MAX_FICTION_THEMES },
            place: { type: "string" },
            settings: { type: "array", items: { type: "string", enum: fictionTopics.filter((topic) => topic.kind === "setting").map((topic) => topic.name) }, maxItems: MAX_FICTION_SETTINGS },
            era: { type: "string" },
            periods: { type: "array", items: { type: "string", enum: fictionTopics.filter((topic) => topic.kind === "period").map((topic) => topic.name) }, maxItems: MAX_FICTION_PERIODS },
          }
        : { topics: { type: "array", items: { type: "string", enum: topicDefinitions.map((topic) => topic.name) }, maxItems: 4 } }),
      traits: {
        type: "array",
        maxItems: 4,
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            id: { type: "string", enum: traitDefinitions.map((trait) => trait.id) },
            strength: { type: "string", enum: ["strong", "present"] },
          },
          required: ["id", "strength"],
        },
      },
      audience: { type: "string", enum: ["broad", "literary"] },
      confidence: { type: "string", enum: ["high", "medium", "low"] },
      rationale: { type: "string" },
    },
    required: [...(fictionTopics ? ["themes", "place", "settings", "era", "periods"] : ["topics"]), "traits", "audience", "confidence", "rationale"],
  };

  let spentUsd = 0;
  let done = 0;
  let failed = 0;
  let stoppedForBudget = false;
  const pending = [...queue];
  const previewRows: Array<{ bookId: string; title: string; author: string; genre?: string; topics: string[]; confidence: string; rationale: string }> = [];
  const save = () => args.preview
    ? fs.writeFile(path.resolve(root, args.preview), `${JSON.stringify({ generatedAt: new Date().toISOString(), model: args.model, books: previewRows.sort((a, b) => a.title.localeCompare(b.title)) }, null, 2)}\n`)
    : Promise.all([writeJson(topicsOutputPath, topicsFile), writeJson(traitsOutputPath, traitsFile)]);
  const worker = async () => {
    while (pending.length) {
      if (spentUsd >= args.budgetUsd) {
        stoppedForBudget = true;
        return;
      }
      const item = pending.shift()!;
      try {
        const { answer, inputTokens, outputTokens } = await callModel(instructions, item.text, schema, args.model);
        spentUsd += llmCostUsd(args.model, inputTokens, outputTokens);
        const topics = fictionTopics ? themesAndSettings(answer, fictionTopics) : cleanFictionTopics(answer.topics ?? [], allowedTopics);
        if (args.preview) {
          previewRows.push({ bookId: item.book.id, title: item.book.title, author: item.book.authors[0]?.name ?? "", genre: item.book.primarySubject, topics, confidence: answer.confidence, rationale: answer.rationale.slice(0, 300) });
          done += 1;
          continue;
        }
        const topicPatch: FictionTopicPatch = {
          ...(topics[0] ? { primaryTopic: topics[0] } : {}),
          topics,
          confidence: answer.confidence,
          method: TOPIC_METHOD,
          model: args.model,
          reviewStatus: "generated",
          rationale: answer.rationale.slice(0, 300),
          inputHash: item.inputHash,
        };
        topicsFile.books[item.book.id] = topicPatch;
        traitsFile.books[item.book.id] = { readerProfile: fictionReaderProfile(answer) };
        done += 1;
        if (done % 50 === 0) {
          await save();
          console.log(`  ${done}/${queue.length} classified, $${spentUsd.toFixed(4)} spent`);
        }
      } catch (error) {
        failed += 1;
        console.warn(`  failed ${item.book.id}: ${error instanceof Error ? error.message.slice(0, 200) : error}`);
      }
    }
  };
  await Promise.all(Array.from({ length: args.concurrency }, worker));
  await save();
  console.log(`Classified ${done}, failed ${failed}, spent $${spentUsd.toFixed(4)}.${stoppedForBudget ? " Stopped at the budget." : ""}`);
}

async function callModel(instructions: string, text: string, schema: object, model: string) {
  const body = {
    model,
    ...(model === "gpt-6-luna" ? { reasoning: { effort: "none" } } : {}),
    input: [
      { role: "system", content: instructions },
      { role: "user", content: text },
    ],
    text: { format: { type: "json_schema", name: "fiction_profile", strict: true, schema } },
  };
  for (let attempt = 1; ; attempt += 1) {
    const response = await fetch("https://api.openai.com/v1/responses", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    }).catch((error: unknown) => (error instanceof Error ? error : new Error(String(error))));
    const retryable = response instanceof Error || response.status === 429 || response.status >= 500;
    if (retryable && attempt < 4) {
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
      continue;
    }
    if (response instanceof Error) throw response;
    if (!response.ok) throw new Error(`OpenAI ${response.status}: ${(await response.text()).slice(0, 200)}`);
    const json = await response.json() as {
      output_text?: string;
      output?: Array<{ content?: Array<{ text?: string }> }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const out = json.output_text ?? json.output?.flatMap((item) => item.content ?? []).map((item) => item.text ?? "").join("") ?? "";
    return {
      answer: JSON.parse(out) as ModelAnswer,
      inputTokens: json.usage?.input_tokens ?? 0,
      outputTokens: json.usage?.output_tokens ?? 0,
    };
  }
}

async function readJson(filePath: string): Promise<JsonFile> {
  try {
    const parsed = JSON.parse(await fs.readFile(filePath, "utf8")) as JsonFile;
    return { ...parsed, books: parsed.books ?? {} };
  } catch {
    return { generatedAt: null, notes: "", books: {} };
  }
}

async function writeJson(filePath: string, file: JsonFile) {
  const books = Object.fromEntries(Object.entries(file.books).sort(([a], [b]) => a.localeCompare(b)));
  await fs.writeFile(filePath, `${JSON.stringify({ ...file, generatedAt: new Date().toISOString(), books }, null, 2)}\n`);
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

function hash(input: string) {
  return createHash("sha256").update(input).digest("hex").slice(0, 16);
}

function estimateTokens(input: string) {
  return Math.ceil(input.length / 4);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
