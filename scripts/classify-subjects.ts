import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Award, AwardAppearance, Book, BookType, PublicData } from "../lib/types";
import { effectiveBookType, normalizeBookType } from "../lib/book-type";
import { awardsByBook, classificationText } from "./subject-classification-input";
import { CLASSIFICATION_MODEL, LLM_PRICING, QUERY_REASONING_EFFORT, type LlmModelId } from "../lib/llm-models";
import {
  cleanFictionClassification,
  fictionResponseFormat,
  fictionSystemPrompt,
  fictionUserContent,
  requestFictionClassification,
} from "./fiction-subject-prompt";
import { readGoldFictionExamples } from "./subject-gold-eval";

type Args = {
  limit?: number;
  budgetUsd: number;
  force: boolean;
  dryRun: boolean;
  model: string;
  concurrency: number;
  bookQuery?: string;
  bookIds?: Set<string>;
  /** Classify only this book type, e.g. fiction. */
  bookType?: BookType;
};

type SubjectDefinitionEntry = {
  id: string;
  name: string;
  bookType?: BookType;
  description: string;
  fallback?: boolean;
  secondaryOnly?: boolean;
};

type SubjectPatch = {
  primarySubject: string;
  secondarySubjects: string[];
  tags?: string[];
  confidence: "high" | "medium" | "low";
  method: "llm";
  model: string;
  rationale: string;
  reviewStatus: "generated" | "reviewed" | "rejected";
  inputHash: string;
};

type GeneratedSubjectsFile = {
  generatedAt: string | null;
  notes: string;
  books: Record<string, SubjectPatch>;
};

type BookReport = {
  bookId: string;
  title: string;
  author: string;
  status: "classified" | "cached" | "failed" | "skipped_budget" | "skipped_no_summary";
  primarySubject?: string;
  secondarySubjects?: string[];
  confidence?: "high" | "medium" | "low";
  rationale?: string;
  error?: string;
};

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const catalogPath = path.join(root, "data", "cache", "catalog.full.generated.json");
const subjectsPath = path.join(root, "sources", "subjects.json");
const generatedPath = path.join(root, "sources", "enrichment", "subjects.generated.json");
const reportPath = path.join(root, "data", "reports", "subject-llm-classification-report.json");

const ESTIMATED_OUTPUT_TOKENS = 160;
/** Part of each input hash, so a prompt change reclassifies books without --force. */
const PROMPT_VERSION = "2026-12-gold-calibrated";
/**
 * Fiction is classified from its summary. Below this length there is no story
 * description to go on, so the book is left to catalog evidence and the
 * General Fiction fallback rather than guessed from its title.
 */
const MIN_FICTION_SUMMARY_CHARS = 150;
const BUDGET_HARD_CEILING_USD = 5;

function modelPricing(model: string) {
  const key = Object.keys(LLM_PRICING).find((id) => model.startsWith(id));
  return key ? LLM_PRICING[key] : LLM_PRICING[CLASSIFICATION_MODEL];
}

function parseArgs(): Args {
  const args = process.argv.slice(2);
  const known = new Set(["--limit", "--budget-usd", "--force", "--dry-run", "--model", "--concurrency", "--book-query", "--book-ids", "--book-type", "--confirm-over-ceiling"]);
  const unknown = args.filter((arg) => arg.startsWith("--") && !known.has(arg));
  if (unknown.length) {
    // Without this, a stray flag such as --help falls through to a full paid run.
    throw new Error(`Unknown option ${unknown.join(", ")}. Options: ${[...known].join(" ")}`);
  }
  const value = (name: string) => {
    const index = args.indexOf(`--${name}`);
    return index >= 0 ? args[index + 1] : undefined;
  };
  const parsed: Args = {
    limit: value("limit") ? Number(value("limit")) : undefined,
    budgetUsd: value("budget-usd") ? Number(value("budget-usd")) : 4,
    force: args.includes("--force"),
    dryRun: args.includes("--dry-run"),
    model: value("model") ?? CLASSIFICATION_MODEL,
    concurrency: value("concurrency") ? Number(value("concurrency")) : 6,
    bookQuery: value("book-query")?.toLowerCase(),
    bookIds: value("book-ids") ? new Set(value("book-ids")!.split(",").map((id) => id.trim()).filter(Boolean)) : undefined,
    bookType: value("book-type") ? normalizeBookType(value("book-type")) : undefined,
  };
  if (parsed.budgetUsd > BUDGET_HARD_CEILING_USD && !args.includes("--confirm-over-ceiling")) {
    throw new Error(
      `Budget $${parsed.budgetUsd} exceeds the $${BUDGET_HARD_CEILING_USD} ceiling. Confirm the spend with the project owner first, then pass --confirm-over-ceiling.`,
    );
  }
  return parsed;
}

async function main() {
  await loadEnvLocal();
  const args = parseArgs();
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is required for subject classification. Set it in .env.local before running subjects:classify.");
  }
  const data = JSON.parse(await fs.readFile(catalogPath, "utf8")) as PublicData;
  const allSubjectDefinitions = (JSON.parse(await fs.readFile(subjectsPath, "utf8")) as SubjectDefinitionEntry[]).filter(
    (subject) => !subject.fallback,
  );
  const subjectsByBookType = (bookType?: BookType) => {
    const resolved = effectiveBookType(bookType);
    const matching = allSubjectDefinitions.filter((subject) => effectiveBookType(subject.bookType) === resolved);
    return matching.length ? matching : allSubjectDefinitions.filter((subject) => effectiveBookType(subject.bookType) === "nonfiction");
  };
  const subjectDefinitions = subjectsByBookType("nonfiction");
  const fictionDefinitions = subjectsByBookType("fiction");
  const fictionSubjects = fictionDefinitions.filter((subject) => !subject.secondaryOnly);
  const fictionTags = fictionDefinitions.filter((subject) => subject.secondaryOnly);
  const fictionPrompt = fictionSystemPrompt(await readGoldFictionExamples());
  const fictionFormat = fictionResponseFormat(fictionSubjects, fictionTags);
  const isFiction = (book: Book) => effectiveBookType(book.bookType) === "fiction";
  const generated = await readGeneratedSubjects();
  const awardText = awardsByBook(data.appearances, data.awards);

  const books = data.books
    .filter((book) => !args.bookType || effectiveBookType(book.bookType) === args.bookType)
    .filter((book) => !args.bookIds || args.bookIds.has(book.id))
    .filter((book) => !args.bookQuery || [book.title, book.subtitle, ...book.authors.map((author) => author.name)].filter(Boolean).join(" ").toLowerCase().includes(args.bookQuery))
    .sort((a, b) => a.id.localeCompare(b.id));
  const inputs = books
    .map((book) => {
      const text = classificationText(book, awardText.get(book.id) ?? "");
      return { book, text, inputHash: hash(`${PROMPT_VERSION}\n${text}`) };
    })
    .filter(({ book, inputHash }) => args.force || generated.books[book.id]?.inputHash !== inputHash)
    .slice(0, args.limit ?? books.length);

  const nonfictionOverheadTokens = estimateTokens(systemPrompt() + subjectListJson(subjectDefinitions));
  const fictionOverheadTokens = estimateTokens(fictionPrompt + JSON.stringify([fictionSubjects, fictionTags]));
  const overheadFor = (book: Book) => (isFiction(book) ? fictionOverheadTokens : nonfictionOverheadTokens);
  const hasFictionSummary = (book: Book) => (book.summary ?? "").trim().length >= MIN_FICTION_SUMMARY_CHARS;
  const estimatedFullCost = inputs
    .filter(({ book }) => !isFiction(book) || hasFictionSummary(book))
    .reduce((sum, item) => sum + costCall(overheadFor(item.book) + estimateTokens(item.text), ESTIMATED_OUTPUT_TOKENS, args.model), 0);
  console.log(
    `Classifying ${inputs.length} books (cached: ${books.length - inputs.length}) with ${args.model}; estimated cost $${estimatedFullCost.toFixed(2)}, budget $${args.budgetUsd}.`,
  );
  if (args.dryRun) return;

  const reportRows: BookReport[] = [];
  let estimatedSpendUsd = 0;
  let completed = 0;
  let failed = 0;
  let stoppedForBudget = false;
  let cursor = 0;
  let dirty = 0;

  const persist = async () => {
    generated.generatedAt = new Date().toISOString();
    generated.notes =
      "Generated subject patches from scripts/classify-subjects.ts. Manual subject corrections belong in sources/curation.json and override this file.";
    generated.books = sortObject(generated.books);
    await fs.writeFile(generatedPath, `${JSON.stringify(generated, null, 2)}\n`);
  };

  const worker = async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= inputs.length) return;
      const { book, text, inputHash } = inputs[index];
      if (isFiction(book) && !hasFictionSummary(book)) {
        if (generated.books[book.id]) dirty += 1;
        delete generated.books[book.id];
        reportRows.push(reportRow(book, { status: "skipped_no_summary" }));
        continue;
      }
      const callCost = costCall(overheadFor(book) + estimateTokens(text), ESTIMATED_OUTPUT_TOKENS, args.model);
      if (estimatedSpendUsd + callCost > args.budgetUsd) {
        stoppedForBudget = true;
        reportRows.push(reportRow(book, { status: "skipped_budget" }));
        continue;
      }
      estimatedSpendUsd += callCost;
      try {
        let result: Omit<SubjectPatch, "method" | "model" | "reviewStatus" | "inputHash">;
        if (isFiction(book)) {
          const answer = await requestFictionClassification(
            args.model as LlmModelId,
            fictionPrompt,
            fictionUserContent(text, fictionSubjects, fictionTags),
            fictionFormat,
          );
          result = cleanFictionClassification(answer.result, fictionSubjects, fictionTags);
        } else {
          const bookSubjects = subjectsByBookType(book.bookType).filter((subject) => !subject.secondaryOnly);
          result = await classifyWithLlm({
            book,
            text,
            subjectDefinitions: bookSubjects,
            allowedSubjects: new Set(bookSubjects.map((subject) => subject.name)),
            args,
          });
        }
        generated.books[book.id] = { ...result, method: "llm", model: args.model, reviewStatus: "generated", inputHash };
        reportRows.push(reportRow(book, { status: "classified", ...result }));
        completed += 1;
        dirty += 1;
      } catch (error) {
        failed += 1;
        reportRows.push(reportRow(book, { status: "failed", error: error instanceof Error ? error.message.slice(0, 240) : String(error) }));
      }
      if ((completed + failed) % 25 === 0) {
        console.log(`  [${completed + failed}/${inputs.length}] failed=${failed} spend=$${estimatedSpendUsd.toFixed(2)}`);
      }
      if (dirty >= 200) {
        dirty = 0;
        await persist();
      }
    }
  };

  await Promise.all(Array.from({ length: Math.max(1, args.concurrency) }, () => worker()));
  await persist();

  const report = {
    generatedAt: new Date().toISOString(),
    model: args.model,
    budgetUsd: args.budgetUsd,
    estimatedSpendUsd: Number(estimatedSpendUsd.toFixed(4)),
    stoppedForBudget,
    totals: {
      considered: inputs.length,
      classified: completed,
      failed,
      skippedForBudget: reportRows.filter((row) => row.status === "skipped_budget").length,
      alreadyCached: books.length - inputs.length,
    },
    books: reportRows.sort((a, b) => a.title.localeCompare(b.title)),
  };
  await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(
    `Subject classification wrote ${completed} patches (${failed} failed${stoppedForBudget ? ", stopped at budget" : ""}); estimated spend $${estimatedSpendUsd.toFixed(2)}.`,
  );
}

function reportRow(book: Book, fields: Partial<BookReport> & { status: BookReport["status"] }): BookReport {
  return {
    bookId: book.id,
    title: book.title,
    author: book.authors.map((author) => author.name).join(", "),
    ...fields,
  };
}

function systemPrompt() {
  return [
    "You classify award-recognized books into a fixed subject/genre taxonomy for a book prize index.",
    "Choose exactly one primarySubject from the provided subject list, plus at most two secondarySubjects when the book genuinely spans categories. Never invent categories.",
    "Classify by the book's dominant frame, not incidental content.",
    "Disambiguation rules:",
    // A December 2026 rerun that made Biography and Memoir yield to the subject a life illuminates, and steered
    // books toward Psychology & Mind and Philosophy & Ideas, matched the editor's blind labels less often than
    // these rules did (5 of 16 changed books versus 8), so it was rolled back. See sources/gold/.
    "- Memoir & Autobiography: the author writes about their own life or experience. Biography: a life story of someone other than the author. A surgeon's or soldier's first-person account is Memoir & Autobiography, not Biography.",
    "- Biography requires the book to be centrally a life story; a history told through people is History (or another subject), not Biography.",
    "- American History: the past centered on the United States. World History: the past centered outside the U.S. or transnational. History: only when neither regional frame fits (e.g. historiography, the history of a practice or object across many regions).",
    "- Prefer a substantive subject (Science, War & Military, Race & Ethnicity, ...) over History when the book is primarily about that domain.",
    "- Secondary subjects: add one only when a reader browsing that subject would expect to find this book there. Most books need zero or one.",
    "Confidence: high when the choice is clear; medium when two subjects are plausible; low when the evidence is thin or contradictory.",
    "Return compact JSON with primarySubject, secondarySubjects, confidence, and a one-sentence rationale.",
  ].join("\n");
}

function subjectListJson(subjectDefinitions: SubjectDefinitionEntry[]) {
  return JSON.stringify(subjectDefinitions.map((subject) => ({ name: subject.name, definition: subject.description })));
}

async function classifyWithLlm({
  book,
  text,
  subjectDefinitions,
  allowedSubjects,
  args,
  correction,
}: {
  book: Book;
  text: string;
  subjectDefinitions: SubjectDefinitionEntry[];
  allowedSubjects: Set<string>;
  args: Args;
  correction?: string;
}) {
  const response = await fetchWithRetry("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
    },
    body: JSON.stringify({
      model: args.model,
      ...(QUERY_REASONING_EFFORT[args.model as LlmModelId] ? { reasoning: { effort: QUERY_REASONING_EFFORT[args.model as LlmModelId] } } : {}),
      input: [
        { role: "system", content: systemPrompt() },
        {
          role: "user",
          content: JSON.stringify({
            book: text,
            subjects: subjectDefinitions.map((subject) => ({ name: subject.name, definition: subject.description })),
            ...(correction ? { correction } : {}),
          }),
        },
      ],
      text: {
        format: {
          type: "json_schema",
          name: "subject_selection",
          schema: {
            type: "object",
            additionalProperties: false,
            properties: {
              primarySubject: { type: "string" },
              secondarySubjects: { type: "array", items: { type: "string" }, maxItems: 2 },
              confidence: { type: "string", enum: ["high", "medium", "low"] },
              rationale: { type: "string" },
            },
            required: ["primarySubject", "secondarySubjects", "confidence", "rationale"],
          },
        },
      },
    }),
  });
  if (!response.ok) throw new Error(`LLM subject selection failed: ${response.status} ${await response.text()}`);
  const json = (await response.json()) as { output_text?: string; output?: Array<{ content?: Array<{ text?: string }> }> };
  const textOut = json.output_text ?? json.output?.flatMap((item) => item.content ?? []).map((item) => item.text ?? "").join("") ?? "";
  const parsed = JSON.parse(textOut) as {
    primarySubject: string;
    secondarySubjects: string[];
    confidence: "high" | "medium" | "low";
    rationale: string;
  };
  if (!allowedSubjects.has(parsed.primarySubject)) {
    if (correction) throw new Error(`LLM returned unknown primary subject "${parsed.primarySubject}" for ${book.id}.`);
    return classifyWithLlm({
      book,
      text,
      subjectDefinitions,
      allowedSubjects,
      args,
      correction: `"${parsed.primarySubject}" is not in the subject taxonomy. You must pick the closest primarySubject from the provided subjects list, even if the fit is imperfect.`,
    });
  }
  const secondarySubjects = [...new Set(parsed.secondarySubjects)]
    .filter((subject) => allowedSubjects.has(subject) && subject !== parsed.primarySubject)
    .slice(0, 2);
  return {
    primarySubject: parsed.primarySubject,
    secondarySubjects,
    confidence: parsed.confidence,
    rationale: parsed.rationale.slice(0, 400),
  };
}

async function loadEnvLocal() {
  for (const filename of [".env.local", ".env"]) {
    try {
      const content = await fs.readFile(path.join(root, filename), "utf8");
      for (const line of content.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
        if (!match) continue;
        const [, key, rawValue] = match;
        if (process.env[key]) continue;
        process.env[key] = rawValue.trim().replace(/^['"]|['"]$/g, "");
      }
    } catch {
      // Optional local env file.
    }
  }
}

async function readGeneratedSubjects(): Promise<GeneratedSubjectsFile> {
  try {
    return JSON.parse(await fs.readFile(generatedPath, "utf8")) as GeneratedSubjectsFile;
  } catch {
    return { generatedAt: null, notes: "", books: {} };
  }
}

async function fetchWithRetry(url: string, init: RequestInit, attempts = 4) {
  let lastResponse: Response | undefined;
  let lastError: unknown;
  const timeoutMs = Number(process.env.CLASSIFY_FETCH_TIMEOUT_MS ?? 60000);
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (response.ok || response.status < 500 || attempt === attempts) return response;
      lastResponse = response;
    } catch (error) {
      lastError = error;
      if (attempt === attempts) throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 750 * attempt));
  }
  if (lastResponse) return lastResponse;
  throw lastError;
}

function hash(input: string) {
  return crypto.createHash("sha256").update(input).digest("hex");
}

function estimateTokens(input: string) {
  return Math.ceil(input.length / 4);
}

function costCall(inputTokens: number, outputTokens: number, model: string) {
  const price = modelPricing(model);
  return (inputTokens / 1_000_000) * price.input + (outputTokens / 1_000_000) * price.output;
}

function sortObject<T>(value: Record<string, T>) {
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
