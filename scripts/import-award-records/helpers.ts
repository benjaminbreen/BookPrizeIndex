import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import { findRawRecordQualityIssues } from "./quality";

export const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const root = path.resolve(__dirname, "..", "..");
export const rawAwardRecordsDir = path.join(root, "data", "raw", "award-records");

export function slugify(input: string) {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 96);
}

export function cleanText(input: string) {
  return decodeHtmlEntities(input)
    .replace(/\s+/g, " ")
    .trim();
}

export async function readPrizeRegistry() {
  const registryPath = path.join(root, "sources", "prizes.json");
  return JSON.parse(await fs.readFile(registryPath, "utf8")) as PrizeRegistryEntry[];
}

export async function writeRawAwardRecords(fileName: string, records: RawAwardRecord[], metadata: Record<string, unknown>) {
  await fs.mkdir(rawAwardRecordsDir, { recursive: true });
  const outputPath = path.join(rawAwardRecordsDir, fileName);
  const qualityIssues = findRawRecordQualityIssues(records);
  if (qualityIssues.length) {
    const summary = qualityIssues
      .slice(0, 12)
      .map((issue) => `${issue.code}: ${issue.year} ${JSON.stringify(issue.title)}`)
      .join("\n");
    throw new Error(`Refusing to write ${fileName}: ${qualityIssues.length} semantic quality issue(s).\n${summary}`);
  }
  if (!process.argv.includes("--allow-historical-rewrite")) {
    const historicalRegressions = await findHistoricalRegressions(outputPath, records);
    if (historicalRegressions.length) {
      throw new Error(
        `Refusing to rewrite ${historicalRegressions.length} established historical record(s) in ${fileName}. ` +
        `Use a source-backed curation change, or rerun with --allow-historical-rewrite after reviewing the diff.\n` +
        historicalRegressions.slice(0, 12).join("\n"),
      );
    }
  }
  const output = {
    generatedAt: new Date().toISOString(),
    metadata,
    records,
  };
  await fs.writeFile(outputPath, `${JSON.stringify(output, null, 2)}\n`);
}

export async function fetchMediaWikiWikitext(pageTitle: string) {
  const params = new URLSearchParams({
    action: "query",
    prop: "revisions",
    titles: pageTitle,
    rvslots: "*",
    rvprop: "content",
    format: "json",
    formatversion: "2",
  });
  let response = await fetchMediaWikiApi(params);
  // Wikimedia rate-limits bursts with 429 + Retry-After; wait and retry a few times.
  for (let attempt = 0; response.status === 429 && attempt < 4; attempt += 1) {
    const waitSeconds = Math.min(Number(response.headers.get("retry-after")) || 30, 120);
    console.warn(`MediaWiki rate limit for ${pageTitle}; retrying in ${waitSeconds}s...`);
    await new Promise((resolve) => setTimeout(resolve, (waitSeconds + 1) * 1000));
    response = await fetchMediaWikiApi(params);
  }
  if (!response.ok) throw new Error(`MediaWiki request failed for ${pageTitle}: ${response.status} ${response.statusText}`);
  const json = await response.json() as {
    query?: {
      pages?: Array<{
        missing?: boolean;
        revisions?: Array<{
          slots?: {
            main?: {
              content?: string;
            };
          };
        }>;
      }>;
    };
  };
  const page = json.query?.pages?.[0];
  if (!page || page.missing) throw new Error(`MediaWiki page not found: ${pageTitle}`);
  const content = page.revisions?.[0]?.slots?.main?.content;
  if (!content) throw new Error(`MediaWiki page has no wikitext content: ${pageTitle}`);
  return content;
}

function fetchMediaWikiApi(params: URLSearchParams) {
  return fetch(`https://en.wikipedia.org/w/api.php?${params}`, {
    headers: {
      "User-Agent": "book-prize-index-importer/0.1 (https://example.invalid; research dataset builder)",
    },
  });
}

export async function fetchHtml(url: string) {
  const response = await fetch(url, {
    headers: {
      "User-Agent": "book-prize-index-importer/0.1 (research dataset builder)",
    },
  });
  if (!response.ok) throw new Error(`HTML request failed for ${url}: ${response.status} ${response.statusText}`);
  return response.text();
}

export function htmlToPlainText(html: string) {
  return cleanText(
    decodeHtmlEntities(
      html
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<br\s*\/?\s*>/gi, " ")
        .replace(/<[^>]+>/g, " "),
    ),
  );
}

export function htmlToLines(html: string) {
  return decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, "")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<\/?(?:h[1-6]|p|li|div|section|article|tr|td|th|br)[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .split(/\n+/)
    .map(cleanText)
    .filter(Boolean);
}

export function wikiToPlainText(input: string) {
  let output = decodeHtmlEntities(input);

  output = output.replace(/\{\{[Ss]ortname\|([^{}]+)\}\}/g, (_match, body: string) => {
    const parts = splitWikiTemplateParameters(body).map((part) => part.trim()).filter(Boolean);
    const params = new Map<string, string>();
    const positional: string[] = [];
    for (const part of parts) {
      const eq = part.indexOf("=");
      if (eq > 0) params.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
      else positional.push(part);
    }
    // Numeric-param sortname used for titles: {{sortname|1=The|2=Rest of Title|nolink=1}}
    if (params.has("1") && params.has("2")) {
      return cleanText(`${params.get("1")} ${params.get("2")}`);
    }
    const first = params.get("first") ?? positional[0] ?? "";
    const last = params.get("last") ?? positional[1] ?? "";
    return cleanText(`${first} ${last}`);
  });
  output = output.replace(/\{\{[Ss]ort\|([^{}]+)\}\}/g, (_match, body: string) => {
    const parts = splitWikiTemplateParameters(body).map((part) => part.trim()).filter(Boolean);
    const params = new Map<string, string>();
    const positional: string[] = [];
    for (const part of parts) {
      const eq = part.indexOf("=");
      if (eq > 0) params.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
      else positional.push(part);
    }
    const first = params.get("1");
    const second = params.get("2");
    if (first && second && /^(?:a|an|the)$/i.test(first) && !new RegExp(`^${first}\\b`, "i").test(second)) {
      return `${first} ${second}`;
    }
    return second ?? first ?? positional[1] ?? positional[0] ?? "";
  });
  output = output.replace(/\{\{nowrap\|([^{}]+)\}\}/g, "$1");
  output = output.replace(/\{\{small\|([^{}]+)\}\}/g, "$1");
  output = output.replace(/\{\{(?:ill|interlanguage link)\|([^{}]+)\}\}/gi, (_match, body: string) => {
    const parts = splitWikiTemplateParameters(body).map((part) => part.trim()).filter(Boolean);
    const params = new Map<string, string>();
    const positional: string[] = [];
    for (const part of parts) {
      const eq = part.indexOf("=");
      if (eq > 0) params.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
      else positional.push(part);
    }
    return cleanText(params.get("lt") ?? positional[0] ?? "");
  });
  output = output.replace(/\{\{efn\|[^{}]*\}\}/gi, "");
  output = output.replace(/<ref\b[^>]*\/>/gi, "");
  output = output.replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, "");
  output = output.replace(/<br\s*\/?>/gi, " ");
  output = output.replace(/<\/?(?:small|span|sup|sub|b|i|em|strong)[^>]*>/gi, "");
  output = output.replace(/\[\[[^\]|]+\|([^\]]+)\]\]/g, "$1");
  output = output.replace(/\[\[([^\]]+)\]\]/g, "$1");
  output = output.replace(/\[https?:\/\/[^\s\]]+\s+([^\]]+)\]/g, "$1");
  output = output.replace(/\{\{[^{}]*\}\}/g, "");
  output = output.replace(/[†‡]/g, "");
  output = output.replace(/data-sort-value="[^"]*"\s*\|/g, "");
  output = output.replace(/'{2,}/g, "");
  output = output.replace(/<!--[\s\S]*?-->/g, "");

  return cleanText(output);
}

export function stripCellAttributes(input: string) {
  const trimmed = input.trim();
  const pipeIndex = trimmed.indexOf("|");
  if (pipeIndex === -1) return trimmed;
  const beforePipe = trimmed.slice(0, pipeIndex);
  if (/^(?:rowspan|colspan|scope|style|class|data-sort-value|width|align|bgcolor)\b/i.test(beforePipe.trim())) {
    return trimmed.slice(pipeIndex + 1).trim();
  }
  return trimmed;
}

export function normalizeAuthorList(input: string) {
  return decodeHtmlEntities(input)
    .split(/\s+(?:and|&)\s+|;\s*/)
    .map((item) => cleanText(item))
    .filter(Boolean);
}

export function decodeHtmlEntities(input: string) {
  const named: Record<string, string> = {
    amp: "&",
    apos: "'",
    auml: "ä",
    ccedil: "ç",
    eacute: "é",
    egrave: "è",
    iacute: "í",
    ldquo: "“",
    lsquo: "‘",
    mdash: "—",
    nbsp: " ",
    ndash: "–",
    oacute: "ó",
    ouml: "ö",
    quot: "\"",
    rdquo: "”",
    rsquo: "’",
    scaron: "š",
    uacute: "ú",
    uuml: "ü",
  };
  return input.replace(/&(#(?:x[\da-f]+|\d+)|[a-z][a-z\d]+);/gi, (entity, body: string) => {
    if (body.startsWith("#x") || body.startsWith("#X")) return String.fromCodePoint(Number.parseInt(body.slice(2), 16));
    if (body.startsWith("#")) return String.fromCodePoint(Number.parseInt(body.slice(1), 10));
    return named[body.toLowerCase()] ?? entity;
  });
}

async function findHistoricalRegressions(outputPath: string, records: RawAwardRecord[]) {
  let existing: RawAwardRecord[] = [];
  try {
    const parsed = JSON.parse(await fs.readFile(outputPath, "utf8")) as { records?: RawAwardRecord[] };
    existing = parsed.records ?? [];
  } catch {
    return [];
  }
  if (!existing.length) return [];
  const latestExistingYear = Math.max(...existing.map((record) => record.year));
  const refreshedKeys = new Set(records.map(stableHistoricalKey));
  return existing
    .filter((record) => record.year < latestExistingYear && !refreshedKeys.has(stableHistoricalKey(record)))
    .map((record) => `${record.year} ${record.status}: ${record.title} — ${record.authors.join("; ")}`);
}

function stableHistoricalKey(record: RawAwardRecord) {
  return [
    record.awardId,
    record.categoryId,
    record.year,
    record.status,
    slugify(record.title),
    record.authors.map(slugify).sort().join("+"),
  ].join(":");
}

export function isLikelyTitle(value: string) {
  if (!value) return false;
  if (/^no award$/i.test(value)) return false;
  return /[a-zA-Z0-9]/.test(value);
}

function splitWikiTemplateParameters(body: string) {
  const parts: string[] = [];
  let start = 0;
  let linkDepth = 0;
  for (let index = 0; index < body.length; index += 1) {
    const pair = body.slice(index, index + 2);
    if (pair === "[[") {
      linkDepth += 1;
      index += 1;
      continue;
    }
    if (pair === "]]" && linkDepth > 0) {
      linkDepth -= 1;
      index += 1;
      continue;
    }
    if (body[index] === "|" && linkDepth === 0) {
      parts.push(body.slice(start, index));
      start = index + 1;
    }
  }
  parts.push(body.slice(start));
  return parts;
}
