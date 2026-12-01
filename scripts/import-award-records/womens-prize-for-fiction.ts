import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import {
  cleanText,
  fetchMediaWikiWikitext,
  isLikelyTitle,
  normalizeAuthorList,
  readPrizeRegistry,
  slugify,
  stripCellAttributes,
  wikiToPlainText,
  writeRawAwardRecords,
} from "./helpers";

const PRIZE_ID = "womens-prize-for-fiction";
const CATEGORY_ID = "womens-prize-for-fiction";
const OUTPUT_FILE = "womens-prize-for-fiction.json";
const SOURCE_PAGE = "List_of_Women's_Prize_for_Fiction_winners";

type WomensPrizeStatus = "winner" | "shortlist";
type PartialRecord = Omit<RawAwardRecord, "status"> & { status: WomensPrizeStatus };

export function parseWomensPrizeRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const tables = extractWikitables(wikitext);
  if (!tables.length) throw new Error("Could not find Women's Prize for Fiction wikitables.");

  const partials: PartialRecord[] = [];
  let currentYear: number | undefined;

  for (const rawTable of tables) {
    const table = stripRefsAndNotes(rawTable);
    const rows = table.split(/\n\|-/).slice(1);

    for (const chunk of rows) {
      const rawCells = parseRowCells(chunk);
      if (!rawCells.length) continue;

      const cells = rawCells.map((cell) => wikiToPlainText(stripCellAttributes(cell)));
      if (cells.some((cell) => /^year$/i.test(cell))) continue;

      let cursor = 0;
      const maybeYear = extractYear(cells[cursor] ?? "");
      if (maybeYear !== undefined) {
        currentYear = maybeYear;
        cursor += 1;
      }
      if (!currentYear) continue;

      const authorCell = cells[cursor];
      const titleCell = cells[cursor + 1];
      const resultCell = cells[cursor + 2] ?? "";
      if (!authorCell || !titleCell) continue;

      const authors = normalizeAuthorList(cleanAuthor(authorCell));
      const title = cleanTitle(titleCell);
      if (!authors.length || !isLikelyTitle(title)) continue;

      const status: WomensPrizeStatus = /winner/i.test(resultCell) || /background\s*:\s*#cddeff/i.test(chunk.split("\n")[0] ?? "")
        ? "winner"
        : "shortlist";

      addOrMerge(partials, {
        awardId: prize.id,
        awardName: prize.name,
        categoryId: category.id,
        categoryName: category.name,
        bookType: category.bookType ?? prize.bookType ?? "fiction",
        year: currentYear,
        status,
        title,
        authors,
        sourceUrl: category.sourceUrl,
        sourceLabel: category.sourceLabel,
        sourceConfidence: category.sourceConfidence,
        notes: category.officialUrl ? `Official URL: ${category.officialUrl}` : undefined,
      });
    }
  }

  return normalizeCoWinners(partials);
}

function extractWikitables(wikitext: string) {
  const tables: string[] = [];
  let pos = 0;
  while (pos < wikitext.length) {
    const start = wikitext.indexOf("{|", pos);
    if (start === -1) break;
    const end = wikitext.indexOf("\n|}", start);
    if (end === -1) break;
    const table = wikitext.slice(start, end);
    if (/wikitable/i.test(table.split("\n")[0] ?? "")) {
      tables.push(table);
    }
    pos = end + 3;
  }
  return tables;
}

function stripRefsAndNotes(input: string) {
  let out = input
    .replace(/<ref\b[^>]*\/>/gi, "")
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, "");
  out = stripBalancedTemplate(out, "efn");
  return out;
}

function stripBalancedTemplate(input: string, templateName: string) {
  const lowerName = templateName.toLowerCase();
  let result = input;
  let guard = 0;
  while (guard < 500) {
    guard += 1;
    const lower = result.toLowerCase();
    const start = lower.indexOf(`{{${lowerName}|`);
    const altStart = lower.indexOf(`{{${lowerName} `);
    const idx = start === -1 ? altStart : altStart === -1 ? start : Math.min(start, altStart);
    if (idx === -1) break;
    let depth = 0;
    let end = -1;
    for (let i = idx; i < result.length - 1; i += 1) {
      const pair = result.slice(i, i + 2);
      if (pair === "{{") {
        depth += 1;
        i += 1;
      } else if (pair === "}}") {
        depth -= 1;
        i += 1;
        if (depth === 0) {
          end = i + 1;
          break;
        }
      }
    }
    if (end === -1) break;
    result = `${result.slice(0, idx)}${result.slice(end)}`;
  }
  return result;
}

function parseRowCells(chunk: string) {
  const cells: string[] = [];
  let current: string[] = [];
  const lines = chunk.split("\n");
  if (lines.length && !/^[!|]/.test(lines[0].trim())) lines.shift();

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^[!|]/.test(trimmed)) {
      if (current.length) cells.push(current.join("\n"));
      const stripped = trimmed.replace(/^[!|]\s*/, "");
      const delimiter = trimmed.startsWith("!") ? "!!" : "||";
      const parts = splitInlineCells(stripped, delimiter);
      current = [parts.shift() ?? ""];
      for (const part of parts) {
        cells.push(current.join("\n"));
        current = [part];
      }
    } else if (current.length) {
      current.push(rawLine);
    }
  }
  if (current.length) cells.push(current.join("\n"));
  return cells.map((cell) => cell.trim()).filter(Boolean);
}

function splitInlineCells(input: string, delimiter: "!!" | "||") {
  const parts: string[] = [];
  let start = 0;
  let linkDepth = 0;
  let templateDepth = 0;
  for (let i = 0; i < input.length; i += 1) {
    const pair = input.slice(i, i + 2);
    if (pair === "[[") { linkDepth += 1; i += 1; continue; }
    if (pair === "]]" && linkDepth > 0) { linkDepth -= 1; i += 1; continue; }
    if (pair === "{{") { templateDepth += 1; i += 1; continue; }
    if (pair === "}}" && templateDepth > 0) { templateDepth -= 1; i += 1; continue; }
    if (pair === delimiter && linkDepth === 0 && templateDepth === 0) {
      parts.push(input.slice(start, i).trim());
      start = i + 2;
      i += 1;
    }
  }
  parts.push(input.slice(start).trim());
  return parts.filter(Boolean);
}

function extractYear(input: string) {
  const match = input.match(/\b(19|20)\d{2}\b/);
  return match ? Number(match[0]) : undefined;
}

function cleanAuthor(input: string) {
  return cleanText(
    input
      .replace(/\[[a-z0-9]+\]/gi, "")
      .replace(/\s*\([^)]*\)\s*$/g, "")
      .replace(/[*†‡]+$/g, ""),
  );
}

function cleanTitle(input: string) {
  return cleanText(
    input
      .replace(/\[[a-z0-9]+\]/gi, "")
      .replace(/^["“](.+)["”]$/, "$1"),
  );
}

function addOrMerge(records: PartialRecord[], record: PartialRecord) {
  const key = `${record.year}:${slugify(record.title)}`;
  const existing = records.find((item) => `${item.year}:${slugify(item.title)}` === key);
  if (!existing) {
    records.push(record);
    return;
  }
  if (statusRank(record.status) < statusRank(existing.status)) {
    existing.status = record.status;
  }
  existing.authors = [...new Set([...existing.authors, ...record.authors])];
}

function normalizeCoWinners(records: PartialRecord[]): RawAwardRecord[] {
  const winnersByYear = new Map<number, PartialRecord[]>();
  for (const record of records.filter((item) => item.status === "winner")) {
    winnersByYear.set(record.year, [...(winnersByYear.get(record.year) ?? []), record]);
  }
  return records
    .map((record) => {
      if (record.status !== "winner") return record;
      const distinctTitles = new Set((winnersByYear.get(record.year) ?? []).map((item) => slugify(item.title)));
      return {
        ...record,
        status: (distinctTitles.size > 1 ? "co_winner" : "winner") as RawAwardRecord["status"],
      };
    })
    .sort((a, b) => b.year - a.year || statusRank(a.status) - statusRank(b.status) || a.title.localeCompare(b.title));
}

function statusRank(status: RawAwardRecord["status"]) {
  if (status === "winner" || status === "co_winner") return 1;
  if (status === "shortlist") return 2;
  return 9;
}

async function main() {
  const registry = await readPrizeRegistry();
  const prize = registry.find((entry) => entry.id === PRIZE_ID);
  if (!prize) throw new Error(`Missing ${PRIZE_ID} in sources/prizes.json`);
  const category = prize.categories.find((entry) => entry.id === CATEGORY_ID);
  if (!category) throw new Error(`Missing ${CATEGORY_ID} in sources/prizes.json`);

  const fileArgIndex = process.argv.indexOf("--wikitext");
  const wikitext = fileArgIndex >= 0 && process.argv[fileArgIndex + 1]
    ? await fs.readFile(process.argv[fileArgIndex + 1], "utf8")
    : await fetchMediaWikiWikitext(SOURCE_PAGE);

  const records = parseWomensPrizeRecords(prize, category, wikitext);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/womens-prize-for-fiction.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    winners: records.filter((r) => r.status === "winner" || r.status === "co_winner").length,
    shortlisted: records.filter((r) => r.status === "shortlist").length,
    yearRange: records.length
      ? `${Math.min(...records.map((r) => r.year))}-${Math.max(...records.map((r) => r.year))}`
      : "none",
  });

  console.log(`Imported ${records.length} Women's Prize for Fiction records.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
