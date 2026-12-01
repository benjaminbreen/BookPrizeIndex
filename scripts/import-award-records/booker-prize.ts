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

const PRIZE_ID = "booker-prize";
const CATEGORY_ID = "booker-prize-fiction";
const OUTPUT_FILE = "booker-prize.json";
const SOURCE_PAGE = "List_of_winners_and_nominated_authors_of_the_Booker_Prize";

type BookerStatus = "winner" | "shortlist" | "longlist";

type PartialRecord = Omit<RawAwardRecord, "status"> & { status: BookerStatus };

export function parseBookerPrizeRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const tableStart = wikitext.search(/\{\|\s*class="?[^"\n]*wikitable/i);
  if (tableStart === -1) throw new Error("Could not find Booker Prize wikitable.");
  const tableEnd = wikitext.indexOf("\n|}", tableStart);
  const rawTable = tableEnd === -1 ? wikitext.slice(tableStart) : wikitext.slice(tableStart, tableEnd);
  // Strip <ref> blocks before row/cell splitting so multiline citations whose
  // continuation lines begin with `|url=...` are never mistaken for table cells.
  const table = rawTable
    .replace(/<ref\b[^>]*\/>/gi, "")
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, "");

  const rawRows = table.split(/\n\|-/).slice(1);
  const partials: PartialRecord[] = [];

  let currentYear: number | undefined;
  let currentStatus: BookerStatus = "shortlist";
  let currentNote: string | undefined;

  for (const chunk of rawRows) {
    const rawCells = parseRowCells(chunk);
    if (!rawCells.length) continue;

    const cells = rawCells.map((cell) => cleanWikiCell(cell));
    if (cells.some((cell) => /^year$/i.test(cell))) continue;

    let cursor = 0;
    const maybeYear = extractYearCell(cells[cursor] ?? "");
    if (maybeYear !== undefined) {
      currentYear = maybeYear.year;
      currentNote = maybeYear.note;
      cursor += 1;
    }
    if (!currentYear) continue;

    const maybeStatus = extractBookerStatus(cells[cursor] ?? "");
    if (maybeStatus) {
      currentStatus = maybeStatus;
      cursor += 1;
    }

    const authorCell = cells[cursor];
    const titleCell = cells[cursor + 1];
    const publisherCell = cells[cursor + 2];
    if (!authorCell || !titleCell) continue;

    const authors = normalizeAuthorList(cleanAuthor(authorCell));
    const title = cleanTitle(titleCell);
    const publisher = cleanPublisher(publisherCell ?? "");
    if (!authors.length || !isLikelyTitle(title)) continue;

    // Skip the special retrospective 1970 Lost Man Booker rows only if they would
    // collide with the regular 1970 edition; instead keep them with an explicit note
    // and distinct status normalization below.
    addOrMerge(partials, {
      awardId: prize.id,
      awardName: prize.name,
      categoryId: category.id,
      categoryName: category.name,
      bookType: category.bookType ?? prize.bookType ?? "fiction",
      year: currentYear,
      status: currentStatus,
      title,
      authors,
      publisher: publisher || undefined,
      sourceUrl: category.sourceUrl,
      sourceLabel: category.sourceLabel,
      sourceConfidence: category.sourceConfidence,
      notes: cleanText([
        category.officialUrl ? `Official URL: ${category.officialUrl}` : "",
        currentNote ?? "",
      ].filter(Boolean).join(" ")) || undefined,
    });
  }

  return normalizeCoWinners(partials);
}

function parseRowCells(chunk: string) {
  const cells: string[] = [];
  let current: string[] = [];
  const lines = chunk.split("\n");
  // Drop optional row attribute line before the first cell.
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

function stripBalancedTemplate(input: string, templateName: string) {
  const lowerName = templateName.toLowerCase();
  let result = input;
  let guard = 0;
  while (guard < 500) {
    guard += 1;
    const match = new RegExp(`\\{\\{\\s*${lowerName}\\b`, "i").exec(result);
    if (!match) break;
    let depth = 0;
    let end = -1;
    for (let i = match.index; i < result.length - 1; i += 1) {
      const pair = result.slice(i, i + 2);
      if (pair === "{{") { depth += 1; i += 1; }
      else if (pair === "}}") {
        depth -= 1;
        i += 1;
        if (depth === 0) { end = i + 1; break; }
      }
    }
    if (end === -1) break;
    result = result.slice(0, match.index) + result.slice(end);
  }
  return result;
}

function cleanWikiCell(rawCell: string) {
  const stripped = stripCellAttributes(rawCell);
  const withoutEfn = stripBalancedTemplate(stripped, "efn");
  return wikiToPlainText(withoutEfn);
}

function extractYearCell(cell: string): { year: number; note?: string } | undefined {
  const trimmed = cleanText(cell);
  if (!/^(?:19|20)\d{2}\b/.test(trimmed)) return undefined;
  const match = trimmed.match(/\b((?:19|20)\d{2})\b/);
  if (!match) return undefined;
  const year = Number(match[1]);
  const note = /lost man booker|retrospective/i.test(trimmed) ? "Retrospective 1970 Lost Man Booker Prize." : undefined;
  return { year, note };
}

function extractBookerStatus(cell: string): BookerStatus | undefined {
  const normalized = cleanText(cell).toLowerCase();
  if (/^winners?\b/.test(normalized)) return "winner";
  if (/^shortlist(?:ed)?\b/.test(normalized)) return "shortlist";
  if (/^longlist(?:ed)?\b/.test(normalized)) return "longlist";
  return undefined;
}

function cleanAuthor(input: string) {
  return cleanText(
    input
      .replace(/\s*\((?:posthumous(?:ly)?|withdrawn|declined)\)\s*/gi, " ")
      .replace(/\s*\[\d+\]\s*/g, " "),
  );
}

function cleanTitle(input: string) {
  return cleanText(
    input
      .replace(/^"(.+)"$/, "$1")
      .replace(/\s*\((?:posthumous(?:ly)?|withdrawn|declined)\)\s*/gi, " ")
      .replace(/\s*\[\d+\]\s*/g, " "),
  );
}

function cleanPublisher(input: string) {
  const cleaned = cleanText(input.replace(/\s*\[\d+\]\s*/g, " "));
  if (!cleaned || /^[*•]/.test(cleaned) || /\(chair\)/i.test(cleaned)) return "";
  return cleaned;
}

function addOrMerge(records: PartialRecord[], record: PartialRecord) {
  const key = `${record.year}:${record.status}:${slugify(record.title)}`;
  const existing = records.find((item) => `${item.year}:${item.status}:${slugify(item.title)}` === key);
  if (!existing) {
    records.push(record);
    return;
  }
  existing.authors = [...new Set([...existing.authors, ...record.authors])];
  if (!existing.publisher && record.publisher) existing.publisher = record.publisher;
}

function normalizeCoWinners(records: PartialRecord[]): RawAwardRecord[] {
  const winnersByYear = new Map<string, PartialRecord[]>();
  for (const record of records.filter((item) => item.status === "winner")) {
    const key = `${record.year}:${record.notes ?? ""}`;
    winnersByYear.set(key, [...(winnersByYear.get(key) ?? []), record]);
  }
  return records.map((record) => {
    if (record.status !== "winner") return record;
    const winners = winnersByYear.get(`${record.year}:${record.notes ?? ""}`) ?? [];
    const distinctTitles = new Set(winners.map((item) => slugify(item.title)));
    return {
      ...record,
      status: distinctTitles.size > 1 ? "co_winner" : "winner",
    };
  });
}

function readArg(flag: string) {
  const index = process.argv.indexOf(flag);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function statusSort(status: RawAwardRecord["status"]) {
  if (status === "winner" || status === "co_winner") return 1;
  if (status === "shortlist") return 2;
  if (status === "longlist") return 3;
  return 9;
}

async function main() {
  const registry = await readPrizeRegistry();
  const prize = registry.find((entry) => entry.id === PRIZE_ID);
  const category = prize?.categories.find((entry) => entry.id === CATEGORY_ID);
  if (!prize || !category) {
    throw new Error(`Missing ${PRIZE_ID} / ${CATEGORY_ID} entry in sources/prizes.json`);
  }

  const localPath = readArg("--wikitext");
  const wikitext = localPath
    ? await fs.readFile(localPath, "utf8")
    : await fetchMediaWikiWikitext(SOURCE_PAGE);

  const records = parseBookerPrizeRecords(prize, category, wikitext);
  records.sort((a, b) => b.year - a.year || statusSort(a.status) - statusSort(b.status) || a.title.localeCompare(b.title));

  if (!records.length) {
    throw new Error("Booker Prize parser returned 0 records.");
  }

  const byStatus = (status: RawAwardRecord["status"]) => records.filter((r) => r.status === status).length;
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/booker-prize.ts",
    source: category.sourceLabel,
    records: records.length,
    winners: byStatus("winner") + byStatus("co_winner"),
    shortlisted: byStatus("shortlist"),
    longlisted: byStatus("longlist"),
    yearRange: `${Math.min(...records.map((r) => r.year))}-${Math.max(...records.map((r) => r.year))}`,
  });

  console.log(
    `Imported ${records.length} Booker Prize records ` +
    `(${byStatus("winner")} winners, ${byStatus("co_winner")} co-winners, ${byStatus("shortlist")} shortlist, ${byStatus("longlist")} longlist).`,
  );
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
