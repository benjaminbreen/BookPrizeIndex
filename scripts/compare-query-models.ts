import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { BASELINE_REASONING_MODEL, DEFAULT_REASONING_MODEL, llmDisplayName } from "../lib/llm-models";

/**
 * Compare query-interpretation models on the semantic search evaluation set.
 *
 * Runs scripts/evaluate-semantic-search.ts once per model, each writing its own
 * report under data/reports/ci-artifacts/model-comparison/, then prints the
 * averages side by side and the queries where the models differ most.
 *
 * Usage:
 *   npm run models:compare               (previous default vs. current default)
 *   npm run models:compare -- --models gpt-5.4-nano,gpt-6-luna,gpt-5.6-luna
 *   npm run models:compare -- --limit 25 --strategy multi
 *
 * Needs OPENAI_API_KEY in .env.local. Each run makes one interpretation call
 * and two small embedding calls per query in data/semantic-evaluation-queries.json,
 * so a comparison costs a few cents. Interpretations are cached per model, so reruns are nearly free.
 */

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const outputDir = path.join(root, "data", "reports", "ci-artifacts", "model-comparison");

type EvaluationReport = {
  queryExpansionModel: string;
  queryCount: number;
  averageNdcgAt10: number;
  averagePrecisionAt10: number;
  averageExcellentAt10: number;
  averageAnchorRecallAt25: number;
  expectedInTop10: number;
  expectedCount: number;
  groups?: Record<string, { averageNdcgAt10: number }>;
  rows: Array<{ query: string; ndcgAt10?: number; metrics?: { ndcgAt10: number } }>;
};

const METRICS: Array<[label: string, read: (report: EvaluationReport) => string]> = [
  ["NDCG@10", (report) => report.averageNdcgAt10.toFixed(3)],
  ["  nonfiction", (report) => report.groups?.nonfiction?.averageNdcgAt10.toFixed(3) ?? "-"],
  ["  fiction", (report) => report.groups?.fiction?.averageNdcgAt10.toFixed(3) ?? "-"],
  ["Precision@10", (report) => report.averagePrecisionAt10.toFixed(3)],
  ["Excellent@10", (report) => report.averageExcellentAt10.toFixed(3)],
  ["Anchor recall@25", (report) => report.averageAnchorRecallAt25.toFixed(3)],
  ["Expected in top 10", (report) => `${report.expectedInTop10}/${report.expectedCount}`],
];

function readArg(name: string) {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

export function rowNdcg(row: EvaluationReport["rows"][number]) {
  return row.metrics?.ndcgAt10 ?? row.ndcgAt10 ?? 0;
}

/** Queries ordered by how much the two reports disagree on NDCG@10. */
export function largestDifferences(baseline: EvaluationReport, candidate: EvaluationReport, count = 5) {
  const candidateByQuery = new Map(candidate.rows.map((row) => [row.query, rowNdcg(row)]));
  return baseline.rows
    .filter((row) => candidateByQuery.has(row.query))
    .map((row) => ({ query: row.query, baseline: rowNdcg(row), candidate: candidateByQuery.get(row.query)! }))
    .sort((a, b) => Math.abs(b.candidate - b.baseline) - Math.abs(a.candidate - a.baseline))
    .slice(0, count);
}

async function hasOpenAiKey() {
  if (process.env.OPENAI_API_KEY) return true;
  for (const filename of [".env.local", ".env"]) {
    const content = await fs.readFile(path.join(root, filename), "utf8").catch(() => "");
    if (/^\s*OPENAI_API_KEY\s*=\s*\S+/m.test(content)) return true;
  }
  return false;
}

function runEvaluation(model: string, reportPath: string, passthrough: string[]) {
  const tsxBin = path.join(root, "node_modules", ".bin", process.platform === "win32" ? "tsx.cmd" : "tsx");
  return new Promise<void>((resolve, reject) => {
    const child = spawn(
      tsxBin,
      ["scripts/evaluate-semantic-search.ts", "--query-model", model, "--report", reportPath, ...passthrough],
      { cwd: root, stdio: ["ignore", "ignore", "inherit"] },
    );
    child.on("error", reject);
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`Evaluation for ${model} exited with code ${code ?? "unknown"}.`))));
  });
}

async function main() {
  const models = (readArg("--models") ?? `${BASELINE_REASONING_MODEL},${DEFAULT_REASONING_MODEL}`)
    .split(",")
    .map((model) => model.trim())
    .filter(Boolean);
  if (models.length < 2) throw new Error("Pass at least two models, e.g. --models gpt-5.4-nano,gpt-6-luna.");
  if (!(await hasOpenAiKey())) {
    throw new Error("OPENAI_API_KEY is not set. Add it to .env.local, then rerun npm run models:compare.");
  }
  const passthrough = ["--limit", "--strategy", "--index"].flatMap((flag) => {
    const value = readArg(flag);
    return value ? [flag, value] : [];
  });

  await fs.mkdir(outputDir, { recursive: true });
  const reports: EvaluationReport[] = [];
  for (const model of models) {
    const reportPath = path.join(outputDir, `semantic-eval-${model}.json`);
    console.log(`Evaluating ${llmDisplayName(model)}...`);
    await runEvaluation(model, reportPath, passthrough);
    reports.push(JSON.parse(await fs.readFile(reportPath, "utf8")) as EvaluationReport);
  }

  const labelWidth = 20;
  const columnWidth = 16;
  console.log("");
  console.log(`Semantic search evaluation (${reports[0].queryCount} queries)`);
  console.log(`${"".padEnd(labelWidth)}${reports.map((report) => llmDisplayName(report.queryExpansionModel).padStart(columnWidth)).join("")}`);
  for (const [label, read] of METRICS) {
    console.log(`${label.padEnd(labelWidth)}${reports.map((report) => read(report).padStart(columnWidth)).join("")}`);
  }

  const [baseline, ...candidates] = reports;
  for (const candidate of candidates) {
    console.log(`\nLargest per-query differences, ${llmDisplayName(baseline.queryExpansionModel)} -> ${llmDisplayName(candidate.queryExpansionModel)} (NDCG@10):`);
    for (const row of largestDifferences(baseline, candidate)) {
      const delta = row.candidate - row.baseline;
      console.log(`  ${delta >= 0 ? "+" : ""}${delta.toFixed(3)}  ${row.baseline.toFixed(3)} -> ${row.candidate.toFixed(3)}  ${row.query}`);
    }
  }
  console.log(`\nReports: ${path.relative(root, outputDir)}/`);
  console.log("Also check the English-edition resolver against its 23 hand-verified cases:");
  for (const model of models) {
    console.log(`  python3 scripts/staging/resolve-english-editions.py --validate --model ${model}`);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
