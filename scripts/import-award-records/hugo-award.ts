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

const PRIZE_ID = "hugo-award";
const CATEGORY_ID = "hugo-best-novel";
const OUTPUT_FILE = "hugo-award.json";
const SOURCE_PAGE = "Hugo_Award_for_Best_Novel";

type HugoStatus = "winner" | "finalist";
type PartialRecord = Omit<RawAwardRecord, "status"> & { status: HugoStatus };

export function parseHugoAwardRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  // Parse only the first wikitable (annual Hugo Award for Best Novel, 1953–present),
  // excluding the retrospective Retro-Hugos table.
  const tableStart = wikitext.search(/\{\|\s*class="?[^"\n]*wikitable/i);
  if (tableStart === -1) throw new Error("Could not find Hugo Award for Best Novel wikitable.");
  const tableEnd = wikitext.indexOf("\n|}", tableStart);
  const rawTable = tableEnd === -1 ? wikitext.slice(tableStart) : wikitext.slice(tableStart, tableEnd);
  const table = stripRefsAndNotes(rawTable);

  const rows = table.split(/\n\|-/).slice(1);
  const partials: PartialRecord[] = [];

  let currentYear: number | undefined;
  let lastRecord: PartialRecord | undefined;

  for (const chunk of rows) {
    const firstLine = chunk.split("\n")[0] ?? "";
    const isHighlightedWinner = /background\s*:\s*(?:lightyellow|#FAEB86|#cddeff)/i.test(firstLine);
    const rawCells = parseRowCells(chunk);
    if (!rawCells.length) continue;

    const plainCells = rawCells.map((cell) => wikiToPlainText(stripCellAttributes(cell)));
    if (plainCells.some((cell) => /^year$/i.test(cell))) continue;

    let cursor = 0;
    const maybeYear = extractYear(plainCells[cursor] ?? "");
    if (maybeYear !== undefined) {
      currentYear = maybeYear;
      cursor += 1;
    }
    if (!currentYear) continue;

    const remainingRaw = rawCells.slice(cursor);
    const remainingPlain = plainCells.slice(cursor);

    // Co-author or translator continuation row (novel & publisher cells were rowspanned above).
    if (remainingRaw.length === 1 && lastRecord && lastRecord.year === currentYear) {
      const continuationText = remainingPlain[0] ?? "";
      if (/\(translator\)/i.test(continuationText)) continue;
      const coAuthors = normalizeAuthorList(cleanAuthor(continuationText));
      if (coAuthors.length) {
        lastRecord.authors = [...new Set([...lastRecord.authors, ...coAuthors])];
      }
      continue;
    }

    const authorPlain = remainingPlain[0] ?? "";
    const titlePlain = remainingPlain[1] ?? "";
    const publisherRaw = remainingRaw[2] ?? "";
    if (!authorPlain || !titlePlain) continue;
    if (/^(?:no award|not awarded|\(no award\))$/i.test(authorPlain) || /^(?:no award|not awarded)$/i.test(titlePlain)) {
      lastRecord = undefined;
      continue;
    }

    const isWinner = isHighlightedWinner || /\*\s*$/.test(authorPlain.replace(/\s*\([^)]*\)\s*$/, ""));
    const authors = normalizeAuthorList(cleanAuthor(authorPlain));
    const title = cleanTitle(titlePlain);
    const publisher = cleanPublisher(stripCellAttributes(publisherRaw));
    if (!authors.length || !isLikelyTitle(title)) {
      lastRecord = undefined;
      continue;
    }

    const record: PartialRecord = {
      awardId: prize.id,
      awardName: prize.name,
      categoryId: category.id,
      categoryName: category.name,
      bookType: category.bookType ?? prize.bookType ?? "fiction",
      year: currentYear,
      status: isWinner ? "winner" : "finalist",
      title,
      authors,
      publisher: publisher || undefined,
      sourceUrl: category.sourceUrl,
      sourceLabel: category.sourceLabel,
      sourceConfidence: category.sourceConfidence,
      notes: category.officialUrl ? `Official URL: ${category.officialUrl}` : undefined,
    };

    lastRecord = addOrMerge(partials, record);
  }

  return normalizeCoWinners(partials);
}

function stripRefsAndNotes(input: string) {
  let out = input
    .replace(/<ref\b[^>]*\/>/gi, "")
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, "");
  out = stripBalancedTemplate(out, "efn");
  out = stripBalancedTemplate(out, "notetag");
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
      if (pair === "{{") { depth += 1; i += 1; }
      else if (pair === "}}") {
        depth -= 1;
        i += 1;
        if (depth === 0) { end = i + 1; break; }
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
      .replace(/[*†‡]+/g, "")
      .replace(/\s*\((?:Chinese|French|Japanese|German|Russian|Spanish|Polish|Korean|translator)\)/gi, "")
      .replace(/\s*\(as\s+[^)]+\)/gi, ""),
  );
}

function cleanTitle(input: string) {
  return cleanText(
    input
      .replace(/\[[a-z0-9]+\]/gi, "")
      .replace(/\s*\(also known as\s+[^)]+\)/gi, "")
      .replace(/^["“](.+)["”]$/, "$1"),
  );
}

function cleanPublisher(rawCell: string) {
  if (!rawCell) return "";
  // Prefer the English translation publisher when both original and translation are listed.
  const segments = rawCell.split(/<br\s*\/?>/i).map((segment) => wikiToPlainText(segment));
  const translationSegment = segments.find((segment) => /\(translation\)/i.test(segment));
  const chosen = translationSegment ?? segments[0] ?? "";
  const cleaned = cleanText(
    chosen
      .replace(/\s*\((?:translation|original)\)/gi, "")
      .replace(/\[[a-z0-9]+\]/gi, ""),
  );
  if (!cleaned || /^(?:n\/a|—|-)$/i.test(cleaned)) return "";
  return cleaned;
}

function addOrMerge(records: PartialRecord[], record: PartialRecord): PartialRecord {
  const key = `${record.year}:${slugify(record.title)}`;
  const existing = records.find((item) => `${item.year}:${slugify(item.title)}` === key);
  if (!existing) {
    records.push(record);
    return record;
  }
  if (statusRank(record.status) < statusRank(existing.status)) {
    existing.status = record.status;
  }
  existing.authors = [...new Set([...existing.authors, ...record.authors])];
  if (!existing.publisher && record.publisher) existing.publisher = record.publisher;
  return existing;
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
  if (status === "finalist") return 2;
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

  const records = parseHugoAwardRecords(prize, category, wikitext);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/hugo-award.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    winners: records.filter((r) => r.status === "winner" || r.status === "co_winner").length,
    finalists: records.filter((r) => r.status === "finalist").length,
    yearRange: records.length
      ? `${Math.min(...records.map((r) => r.year))}-${Math.max(...records.map((r) => r.year))}`
      : "none",
  });

  console.log(`Imported ${records.length} Hugo Award for Best Novel records.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
