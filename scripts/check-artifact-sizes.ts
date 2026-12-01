import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { measureFunctionSizes } from "./function-sizes";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const GITHUB_WARN_BYTES = 45 * 1024 * 1024;
const GITHUB_FAIL_BYTES = 95 * 1024 * 1024;
// Vercel rejects any single server function over 250 MB uncompressed. Fail a
// little below that so a build stops with a readable message, and warn early
// enough to plan the next storage change.
const FUNCTION_WARN_BYTES = 200 * 1024 * 1024;
const FUNCTION_FAIL_BYTES = 240 * 1024 * 1024;
const FUNCTIONS_SHOWN = 8;

const TRACKED_DIRS = [
  "data/public",
  "sources/enrichment",
  "data/reports",
  "public/data",
  "public/book-covers",
  "public/fun",
];

type FileStat = {
  relativePath: string;
  bytes: number;
};

async function walkFiles(dir: string, acc: FileStat[] = []): Promise<FileStat[]> {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return acc;
  }
  for (const entry of entries) {
    if (entry.name === "ci-artifacts") continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walkFiles(fullPath, acc);
    } else if (entry.isFile()) {
      const stat = await fs.stat(fullPath);
      acc.push({ relativePath: path.relative(root, fullPath), bytes: stat.size });
    }
  }
  return acc;
}

function formatMb(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function main() {
  const dirSummaries: Array<{ dir: string; files: number; bytes: number }> = [];
  const allFiles: FileStat[] = [];

  for (const dir of TRACKED_DIRS) {
    const files = await walkFiles(path.join(root, dir));
    allFiles.push(...files);
    dirSummaries.push({
      dir,
      files: files.length,
      bytes: files.reduce((sum, file) => sum + file.bytes, 0),
    });
  }

  const requireBuild = process.argv.includes("--require-build");
  const functionSizes = await measureFunctionSizes(root);
  if (!functionSizes && requireBuild) {
    throw new Error("No production build found in .next/server. Run `npx next build` before `size:check -- --require-build`.");
  }
  const warnFunctions = (functionSizes ?? []).filter((item) => item.bytes >= FUNCTION_WARN_BYTES && item.bytes < FUNCTION_FAIL_BYTES);
  const failFunctions = (functionSizes ?? []).filter((item) => item.bytes >= FUNCTION_FAIL_BYTES);

  const largest = [...allFiles].sort((a, b) => b.bytes - a.bytes).slice(0, 12);
  const warnFiles = allFiles.filter((file) => file.bytes >= GITHUB_WARN_BYTES && file.bytes < GITHUB_FAIL_BYTES);
  const failFiles = allFiles.filter((file) => file.bytes >= GITHUB_FAIL_BYTES);

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ dirSummaries, functionSizes, largest, warnFiles, failFiles }, null, 2));
  } else {
    console.log("Artifact Size Budget Check");
    console.log("==========================");
    for (const summary of dirSummaries) {
      console.log(`  ${summary.dir.padEnd(22)} ${String(summary.files).padStart(6)} files  ${formatMb(summary.bytes).padStart(9)}`);
    }
    console.log("");
    if (functionSizes) {
      console.log(`Largest server functions (warn ${formatMb(FUNCTION_WARN_BYTES)}, fail ${formatMb(FUNCTION_FAIL_BYTES)}; Vercel limit 250 MB each):`);
      for (const item of functionSizes.slice(0, FUNCTIONS_SHOWN)) {
        const marker = item.bytes >= FUNCTION_FAIL_BYTES ? " [OVER LIMIT]" : item.bytes >= FUNCTION_WARN_BYTES ? " [WARN]" : "";
        console.log(`  ${formatMb(item.bytes).padStart(9)}  ${item.route}${marker}`);
        const parts = item.groups.filter((group) => group.bytes >= 1024 * 1024).slice(0, 3);
        if (parts.length) console.log(`             ${parts.map((group) => `${group.group} ${formatMb(group.bytes)}`).join(" · ")}`);
      }
      console.log(`  (${functionSizes.length} functions measured from .next/server traces)`);
    } else {
      console.log("Server functions: not measured (no production build in .next/server; run `npx next build` first).");
    }
    console.log("");
    console.log("Largest committed/generated files:");
    for (const file of largest) {
      const marker = file.bytes >= GITHUB_FAIL_BYTES ? " [OVER LIMIT]" : file.bytes >= GITHUB_WARN_BYTES ? " [WARN]" : "";
      console.log(`  ${formatMb(file.bytes).padStart(8)}  ${file.relativePath}${marker}`);
    }
    if (warnFiles.length) {
      console.warn(`\nWarning: ${warnFiles.length} file(s) exceed ${formatMb(GITHUB_WARN_BYTES)} (approaching GitHub's 50/100 MB limits).`);
    }
    if (warnFunctions.length) {
      console.warn(`\nWarning: ${warnFunctions.length} server function(s) are over ${formatMb(FUNCTION_WARN_BYTES)}: ${warnFunctions.map((item) => item.route).join(", ")}.`);
    }
  }

  if (failFiles.length || failFunctions.length) {
    throw new Error(
      [
        "Artifact size budget exceeded:",
        failFiles.length ? `${failFiles.length} file(s) >= ${formatMb(GITHUB_FAIL_BYTES)}` : "",
        ...failFunctions.map((item) => `${item.route} is ${formatMb(item.bytes)} (limit ${formatMb(FUNCTION_FAIL_BYTES)})`),
      ].filter(Boolean).join("\n  "),
    );
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
