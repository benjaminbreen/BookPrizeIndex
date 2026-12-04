/**
 * Imports summaries written by the sourced-summary agent
 * (scripts/prompts/sourced-summary-agent.md) into
 * sources/enrichment/summaries.sourced.generated.json.
 *
 * Each summary cites the page it was written from. Only rows with status
 * "found" are imported by default; "uncertain" rows need --include-uncertain
 * after a person has checked them. Rows that fail the checks below are listed
 * and skipped. Earlier imports are kept; a new row for the same book replaces
 * the old one.
 *
 *   npx tsx scripts/import-sourced-summaries.ts sources/sourced-summaries/*.json
 *   npx tsx scripts/import-sourced-summaries.ts --dry-run sources/sourced-summaries/*.json
 *
 * Reviewed agent results are kept in sources/sourced-summaries/ so this file
 * can be rebuilt from them.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { SourceConfidence, SourceRef } from "../lib/types";

export type AgentRow = {
  bookId: string;
  status: "found" | "not_found" | "uncertain";
  summary?: string;
  sourceUrl?: string;
  sourceTitle?: string;
  sourceType?: string;
  matchEvidence?: string;
  notes?: string;
};

type SourcedPatch = {
  generatedAt: string;
  notes: string;
  books: Record<string, { summary: string; sourceIds: string[] }>;
  sources: Record<string, SourceRef>;
};

const MIN_SUMMARY_CHARS = 150;
const MAX_SUMMARY_CHARS = 900;
const BLOCKED_HOSTS = [/(^|\.)sparknotes\.com$/, /(^|\.)coursehero\.com$/, /(^|\.)gradesaver\.com$/, /(^|\.)bookey\.app$/, /(^|\.)shortform\.com$/];

const CONFIDENCE_BY_TYPE: Record<string, SourceConfidence> = {
  publisher: "official",
  prize: "official",
  wikipedia: "secondary",
  review: "secondary",
  library: "catalog",
};

export function rowProblem(row: AgentRow, knownBookIds: Set<string>, includeUncertain: boolean): string | undefined {
  if (!knownBookIds.has(row.bookId)) return "unknown book id";
  if (row.status === "not_found") return "not found";
  if (row.status === "uncertain" && !includeUncertain) return "uncertain match";
  if (row.status !== "found" && row.status !== "uncertain") return `unknown status ${row.status}`;
  const summary = row.summary?.trim() ?? "";
  if (summary.length < MIN_SUMMARY_CHARS) return `summary shorter than ${MIN_SUMMARY_CHARS} characters`;
  if (summary.length > MAX_SUMMARY_CHARS) return `summary longer than ${MAX_SUMMARY_CHARS} characters`;
  if (/["“”]/.test(summary)) return "summary contains a quotation";
  let url: URL;
  try {
    url = new URL(row.sourceUrl ?? "");
  } catch {
    return "missing or invalid source URL";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "source URL is not a web page";
  if (BLOCKED_HOSTS.some((pattern) => pattern.test(url.hostname))) return `blocked source host ${url.hostname}`;
  if (!row.matchEvidence?.trim()) return "no match evidence";
  return undefined;
}

export function sourceForRow(row: AgentRow, slug: string, accessedAt: string): SourceRef {
  const type = row.sourceType ?? "other";
  return {
    id: `source-sourced-summary-${slug}`,
    label: row.sourceTitle?.trim() || `Summary source for ${slug}`,
    url: row.sourceUrl!,
    accessedAt,
    confidence: CONFIDENCE_BY_TYPE[type] ?? "unknown",
    field: "summary",
    note: `Summary written by an AI agent from this ${type} page only. Match evidence: ${row.matchEvidence!.trim().slice(0, 300)}${row.notes ? ` Notes: ${row.notes.trim().slice(0, 300)}` : ""}`,
  };
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const outputPath = path.join(root, "sources", "enrichment", "summaries.sourced.generated.json");
  const catalogPath = path.join(root, "data", "cache", "catalog.full.generated.json");
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const includeUncertain = args.includes("--include-uncertain");
  const files = args.filter((arg) => !arg.startsWith("--"));
  if (!files.length) throw new Error("Pass one or more agent result JSON files.");

  const catalog = JSON.parse(await fs.readFile(catalogPath, "utf8")) as { books: Array<{ id: string; slug: string }> };
  const slugs = new Map(catalog.books.map((book) => [book.id, book.slug]));
  const existing = JSON.parse(await fs.readFile(outputPath, "utf8").catch(() => "{}")) as Partial<SourcedPatch>;
  const generatedAt = new Date().toISOString();
  const patch: SourcedPatch = {
    generatedAt,
    notes: "Summaries written by an AI agent from the cited page only (scripts/prompts/sourced-summary-agent.md). Each book cites its source. Manual corrections belong in sources/curation.json.",
    books: { ...(existing.books ?? {}) },
    sources: { ...(existing.sources ?? {}) },
  };

  const skipped: Array<{ bookId: string; reason: string }> = [];
  let imported = 0;
  for (const file of files) {
    const rows = JSON.parse(await fs.readFile(path.resolve(file), "utf8")) as AgentRow[];
    for (const row of rows) {
      const problem = rowProblem(row, new Set(slugs.keys()), includeUncertain);
      if (problem) {
        skipped.push({ bookId: row.bookId, reason: problem });
        continue;
      }
      const source = sourceForRow(row, slugs.get(row.bookId)!, generatedAt);
      patch.books[row.bookId] = { summary: row.summary!.trim(), sourceIds: [source.id] };
      patch.sources[source.id] = source;
      imported += 1;
    }
  }

  patch.books = Object.fromEntries(Object.entries(patch.books).sort(([a], [b]) => a.localeCompare(b)));
  patch.sources = Object.fromEntries(Object.entries(patch.sources).sort(([a], [b]) => a.localeCompare(b)));
  console.log(`Imported ${imported} summaries; skipped ${skipped.length}. File now holds ${Object.keys(patch.books).length} books.`);
  for (const row of skipped) console.log(`  skipped ${row.bookId}: ${row.reason}`);
  if (!dryRun) await fs.writeFile(outputPath, `${JSON.stringify(patch, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
