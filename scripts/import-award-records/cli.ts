import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isBookType, type BookType } from "../../lib/book-type";
import type { AwardRegistryType, PrizeRegistryEntry, PrizeScope } from "../../lib/award-records";
import { readPrizeRegistry, slugify } from "./helpers";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..", "..");
const importersDir = __dirname;
const registryPath = path.join(root, "sources", "prizes.json");

const NON_IMPORTER_FILES = new Set([
  "cli.ts",
  "helpers.ts",
  "mixed-form-records.ts",
  "official-recent-records.ts",
  "quality.ts",
  "validate.ts",
  "wikitable.ts",
  "wikitable-grid.ts",
]);

const IMPORTER_ALIASES: Record<string, string> = {
  nba: "national-book-awards",
  "pulitzer-prize": "pulitzer",
  "baillie-gifford-prize": "baillie-gifford",
  "cundill-history-prize": "cundill",
  "wolfson-history-prize": "wolfson",
  "bancroft-prize": "bancroft",
  "orwell-prize": "orwell",
  "duff-cooper-prize": "duff-cooper",
  "lionel-gelber-prize": "lionel-gelber",
  "kirkus-prize": "kirkus",
  "andrew-carnegie-medals": "carnegie",
  "national-book-critics-circle-awards": "nbcc",
  "los-angeles-times-book-prize": "latimes",
  "prose-awards": "prose",
  "costa-book-awards": "costa",
  "ft-business-book-of-the-year": "ft-business-book",
  "royal-society-science-book-prize": "royal-society",
  "phi-beta-kappa-book-awards": "phi-beta-kappa",
};

export type ScaffoldPrizeOptions = {
  id: string;
  name: string;
  organization: string;
  geography: string;
  bookType: BookType;
  awardType: AwardRegistryType;
  scope: PrizeScope;
  categoryId: string;
  categoryName: string;
  sourceUrl: string;
  sourceLabel: string;
  officialUrl?: string;
  importStrategy: string;
};

export async function listImporters(dir = importersDir): Promise<string[]> {
  const entries = await fs.readdir(dir);
  return entries
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts") && !NON_IMPORTER_FILES.has(file))
    .map((file) => file.replace(/\.ts$/, ""))
    .sort((a, b) => a.localeCompare(b));
}

export async function resolveImporterScript(query: string, dir = importersDir): Promise<string | null> {
  const normalized = slugify(query);
  const available = await listImporters(dir);
  const candidateNames = [
    normalized,
    IMPORTER_ALIASES[normalized],
    normalized.replace(/-(?:prize|award|awards|book-prize|book-award)$/, ""),
  ].filter((item): item is string => Boolean(item));

  for (const name of candidateNames) {
    if (available.includes(name)) return path.join(dir, `${name}.ts`);
  }
  return null;
}

export function buildPrizeRegistryEntry(options: ScaffoldPrizeOptions): PrizeRegistryEntry {
  return {
    id: options.id,
    name: options.name,
    awardType: options.awardType,
    scope: options.scope,
    bookType: options.bookType,
    organization: options.organization,
    geography: options.geography,
    ...(options.officialUrl ? { officialUrl: options.officialUrl } : {}),
    categories: [
      {
        id: options.categoryId,
        name: options.categoryName,
        bookType: options.bookType,
        ...(options.officialUrl ? { officialUrl: options.officialUrl } : {}),
        sourceUrl: options.sourceUrl,
        sourceLabel: options.sourceLabel,
        sourceConfidence: options.sourceUrl.includes("wikipedia.org") ? "secondary" : "official",
        importStrategy: options.importStrategy,
      },
    ],
  };
}

export function renderImporterTemplate(options: ScaffoldPrizeOptions): string {
  const fnName = `parse${pascalCase(options.id)}Records`;
  const isWikipedia = options.sourceUrl.includes("wikipedia.org");
  const fetchHelper = isWikipedia ? "fetchMediaWikiWikitext" : "fetchHtml";
  const pageTitle = isWikipedia
    ? decodeURIComponent(options.sourceUrl.split("/wiki/")[1] ?? options.name).replace(/_/g, " ")
    : options.sourceUrl;

  return `import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import {
  cleanText,
  ${fetchHelper},
  isLikelyTitle,
  normalizeAuthorList,
  readPrizeRegistry,
  writeRawAwardRecords,
} from "./helpers";

const PRIZE_ID = ${JSON.stringify(options.id)};
const CATEGORY_ID = ${JSON.stringify(options.categoryId)};
const OUTPUT_FILE = ${JSON.stringify(`${options.id}.json`)};
const SOURCE_TARGET = ${JSON.stringify(pageTitle)};

export function ${fnName}(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  sourceText: string,
): RawAwardRecord[] {
  // TODO: Implement deterministic parsing for ${options.name}.
  // Reuse wikitable.ts helpers for Wikipedia wikitables or htmlToLines() for HTML archives.
  void prize;
  void category;
  void sourceText;
  void cleanText;
  void isLikelyTitle;
  void normalizeAuthorList;
  return [];
}

async function main() {
  const registry = await readPrizeRegistry();
  const prize = registry.find((entry) => entry.id === PRIZE_ID);
  const category = prize?.categories.find((entry) => entry.id === CATEGORY_ID);
  if (!prize || !category) {
    throw new Error(\`Missing \${PRIZE_ID} / \${CATEGORY_ID} entry in sources/prizes.json\`);
  }

  console.log(\`Fetching \${prize.name} from \${SOURCE_TARGET}...\`);
  const sourceText = await ${fetchHelper}(SOURCE_TARGET);
  const records = ${fnName}(prize, category, sourceText);
  if (!records.length) {
    throw new Error(\`Parser for \${PRIZE_ID} returned 0 records; implement ${fnName}() before importing.\`);
  }

  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: ${JSON.stringify(`scripts/import-award-records/${options.id}.ts`)},
    source: category.sourceLabel,
    records: records.length,
  });
  console.log(\`Imported \${records.length} \${prize.name} records into \${OUTPUT_FILE}.\`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
`;
}

export function renderImporterTestTemplate(options: ScaffoldPrizeOptions): string {
  const fnName = `parse${pascalCase(options.id)}Records`;
  return `import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { ${fnName} } from "./${options.id}";

const samplePrize: PrizeRegistryEntry = {
  id: ${JSON.stringify(options.id)},
  name: ${JSON.stringify(options.name)},
  awardType: ${JSON.stringify(options.awardType)},
  scope: ${JSON.stringify(options.scope)},
  bookType: ${JSON.stringify(options.bookType)},
  organization: ${JSON.stringify(options.organization)},
  geography: ${JSON.stringify(options.geography)},
  categories: [],
};

const sampleCategory: PrizeCategoryRegistryEntry = {
  id: ${JSON.stringify(options.categoryId)},
  name: ${JSON.stringify(options.categoryName)},
  bookType: ${JSON.stringify(options.bookType)},
  sourceUrl: ${JSON.stringify(options.sourceUrl)},
  sourceLabel: ${JSON.stringify(options.sourceLabel)},
  sourceConfidence: ${JSON.stringify(options.sourceUrl.includes("wikipedia.org") ? "secondary" : "official")},
  importStrategy: ${JSON.stringify(options.importStrategy)},
};

test("${options.name} parser returns normalized records from a fixture", () => {
  const records = ${fnName}(samplePrize, sampleCategory, "");
  assert.ok(Array.isArray(records));
});
`;
}

function pascalCase(slug: string) {
  return slug
    .split(/[^a-z0-9]+/i)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join("");
}

function readFlag(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index < 0 || index + 1 >= args.length) return undefined;
  return args[index + 1];
}

async function runImport(args: string[]) {
  if (!args.length || args.includes("--list") || args.includes("-l") || args.includes("--help")) {
    const importers = await listImporters();
    console.log(`Available prize importers (${importers.length}):`);
    for (const name of importers) console.log(`  - ${name}`);
    console.log("\nUsage: npm run award:import -- <prize-id> [--allow-historical-rewrite]");
    return;
  }

  const [target, ...forwardedArgs] = args;
  const scriptPath = await resolveImporterScript(target);
  if (!scriptPath) {
    throw new Error(`No importer found matching "${target}". Run \`npm run award:import -- --list\` to see available importers.`);
  }

  const tsxBin = path.join(root, "node_modules", ".bin", process.platform === "win32" ? "tsx.cmd" : "tsx");
  await new Promise<void>((resolve, reject) => {
    const child = spawn(tsxBin, [scriptPath, ...forwardedArgs], {
      cwd: root,
      stdio: "inherit",
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Importer ${path.basename(scriptPath)} exited with code ${code ?? "unknown"}.`));
    });
  });
}

async function runNew(args: string[]) {
  if (args.includes("--help") || !args.length) {
    console.log(
      [
        "Scaffold a new prize registry entry, guarded TypeScript importer, and fixture test.",
        "",
        "Usage:",
        "  npm run award:new -- \\",
        "    --id booker-prize \\",
        "    --name \"Booker Prize\" \\",
        "    --org \"Booker Prize Foundation\" \\",
        "    --geography \"United Kingdom / International\" \\",
        "    --book-type fiction \\",
        "    --category-id booker-prize-fiction \\",
        "    --category-name \"Fiction\" \\",
        "    --source-url \"https://en.wikipedia.org/wiki/Booker_Prize\" \\",
        "    [--official-url \"https://thebookerprizes.com/\"] \\",
        "    [--award-type major_award|award] \\",
        "    [--scope general|subject|discipline] \\",
        "    [--dry-run]",
      ].join("\n"),
    );
    return;
  }

  const rawId = readFlag(args, "--id");
  const name = readFlag(args, "--name");
  const organization = readFlag(args, "--org") ?? readFlag(args, "--organization");
  const geography = readFlag(args, "--geography");
  const sourceUrl = readFlag(args, "--source-url");
  if (!rawId || !name || !organization || !geography || !sourceUrl) {
    throw new Error("Required flags: --id, --name, --org, --geography, --source-url (run with --help for an example).");
  }

  const id = slugify(rawId);
  const rawBookType = readFlag(args, "--book-type") ?? "nonfiction";
  if (!isBookType(rawBookType)) {
    throw new Error(`Invalid --book-type "${rawBookType}".`);
  }
  const rawAwardType = readFlag(args, "--award-type") ?? "award";
  if (rawAwardType !== "award" && rawAwardType !== "major_award") {
    throw new Error(`Invalid --award-type "${rawAwardType}" (expected "award" or "major_award").`);
  }
  const rawScope = readFlag(args, "--scope") ?? "general";
  if (rawScope !== "general" && rawScope !== "subject" && rawScope !== "discipline") {
    throw new Error(`Invalid --scope "${rawScope}" (expected "general", "subject", or "discipline").`);
  }
  const categoryName = readFlag(args, "--category-name") ?? (rawBookType === "fiction" ? "Fiction" : "Nonfiction");
  const categoryId = slugify(readFlag(args, "--category-id") ?? `${id}-${categoryName}`);
  const sourceLabel = readFlag(args, "--source-label") ?? (sourceUrl.includes("wikipedia.org") ? `Wikipedia: ${name}` : `${name} official archive`);
  const officialUrl = readFlag(args, "--official-url");
  const importStrategy = readFlag(args, "--strategy") ?? (sourceUrl.includes("wikipedia.org") ? "mediawiki-wikitable" : "html-archive");
  const dryRun = args.includes("--dry-run");

  const options: ScaffoldPrizeOptions = {
    id,
    name,
    organization,
    geography,
    bookType: rawBookType,
    awardType: rawAwardType,
    scope: rawScope,
    categoryId,
    categoryName,
    sourceUrl,
    sourceLabel,
    officialUrl,
    importStrategy,
  };

  const importerPath = path.join(importersDir, `${id}.ts`);
  const testPath = path.join(importersDir, `${id}.test.ts`);
  const entry = buildPrizeRegistryEntry(options);

  if (dryRun) {
    console.log("Dry run — would add prize registry entry:");
    console.log(JSON.stringify(entry, null, 2));
    console.log(`Would create: ${path.relative(root, importerPath)}`);
    console.log(`Would create: ${path.relative(root, testPath)}`);
    return;
  }

  for (const filePath of [importerPath, testPath]) {
    try {
      await fs.access(filePath);
      throw new Error(`Refusing to overwrite existing file: ${path.relative(root, filePath)}`);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
  }

  const registry = await readPrizeRegistry();
  if (registry.some((prize) => prize.id === id)) {
    throw new Error(`Prize "${id}" already exists in sources/prizes.json.`);
  }
  registry.push(entry);

  await Promise.all([
    fs.writeFile(registryPath, `${JSON.stringify(registry, null, 2)}\n`),
    fs.writeFile(importerPath, renderImporterTemplate(options)),
    fs.writeFile(testPath, renderImporterTestTemplate(options)),
  ]);

  console.log(`Scaffolded prize "${id}":`);
  console.log(`  - Updated sources/prizes.json`);
  console.log(`  - Created ${path.relative(root, importerPath)}`);
  console.log(`  - Created ${path.relative(root, testPath)}`);
  console.log(`\nNext: implement the parser, run \`npm run award:import -- ${id}\`, then \`npm run verify:fast\`.`);
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (command === "import") {
    await runImport(rest);
    return;
  }
  if (command === "new") {
    await runNew(rest);
    return;
  }
  console.log("Usage:");
  console.log("  npm run award:import -- <prize-id> [--allow-historical-rewrite]");
  console.log("  npm run award:import -- --list");
  console.log("  npm run award:new -- --help");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
}
