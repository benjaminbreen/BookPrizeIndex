import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const GITHUB_WARN_BYTES = 45 * 1024 * 1024;
const GITHUB_FAIL_BYTES = 95 * 1024 * 1024;
const VERCEL_WARN_BYTES = 180 * 1024 * 1024;
const VERCEL_FAIL_BYTES = 240 * 1024 * 1024;

const TRACKED_DIRS = [
  "data/public",
  "sources/enrichment",
  "data/reports",
  "public/data",
  "public/book-covers",
  "public/fun",
];

const SERVERLESS_RUNTIME_FILES = [
  "data/public/catalog-books.json",
  "data/public/catalog-entities.json",
  "data/public/browse.json",
  "data/public/book-semantic-index.json",
  "data/public/book-semantic-index.f32",
  "data/public/book-semantic-index.experience.f32",
  "public/data/latest/book-prize-index.json",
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

  let runtimeBytes = 0;
  for (const relPath of SERVERLESS_RUNTIME_FILES) {
    try {
      const stat = await fs.stat(path.join(root, relPath));
      runtimeBytes += stat.size;
    } catch {
      // Optional file may not exist yet.
    }
  }

  const largest = [...allFiles].sort((a, b) => b.bytes - a.bytes).slice(0, 12);
  const warnFiles = allFiles.filter((file) => file.bytes >= GITHUB_WARN_BYTES && file.bytes < GITHUB_FAIL_BYTES);
  const failFiles = allFiles.filter((file) => file.bytes >= GITHUB_FAIL_BYTES);

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify({ dirSummaries, runtimeBytes, largest, warnFiles, failFiles }, null, 2));
  } else {
    console.log("Artifact Size Budget Check");
    console.log("==========================");
    for (const summary of dirSummaries) {
      console.log(`  ${summary.dir.padEnd(22)} ${String(summary.files).padStart(6)} files  ${formatMb(summary.bytes).padStart(9)}`);
    }
    console.log("");
    console.log(`Serverless runtime JSON/F32 footprint: ${formatMb(runtimeBytes)} (warn ${formatMb(VERCEL_WARN_BYTES)}, limit ${formatMb(VERCEL_FAIL_BYTES)})`);
    console.log("");
    console.log("Largest committed/generated files:");
    for (const file of largest) {
      const marker = file.bytes >= GITHUB_FAIL_BYTES ? " [OVER LIMIT]" : file.bytes >= GITHUB_WARN_BYTES ? " [WARN]" : "";
      console.log(`  ${formatMb(file.bytes).padStart(8)}  ${file.relativePath}${marker}`);
    }
    if (warnFiles.length) {
      console.warn(`\nWarning: ${warnFiles.length} file(s) exceed ${formatMb(GITHUB_WARN_BYTES)} (approaching GitHub's 50/100 MB limits).`);
    }
    if (runtimeBytes >= VERCEL_WARN_BYTES) {
      console.warn(`\nWarning: Serverless runtime footprint (${formatMb(runtimeBytes)}) is approaching Vercel's 250 MB uncompressed bundle limit.`);
    }
  }

  if (failFiles.length || runtimeBytes >= VERCEL_FAIL_BYTES) {
    throw new Error(
      `Artifact size budget exceeded: ${failFiles.length} file(s) >= ${formatMb(GITHUB_FAIL_BYTES)}; runtime footprint ${formatMb(runtimeBytes)}.`,
    );
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
