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

const PRIZE_ID = "pulitzer-prize";
const CATEGORY_ID = "pulitzer-fiction";
const OUTPUT_FILE = "pulitzer-fiction.json";
const SOURCE_PAGE = "Pulitzer_Prize_for_Fiction";

type PartialRecord = Omit<RawAwardRecord, "status"> & { status: "winner" | "finalist" };

export function parsePulitzerFictionRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const tableStart = wikitext.search(/\{\|\s*class="?[^"\n]*wikitable/i);
  if (tableStart === -1) throw new Error("Could not find Pulitzer Prize for Fiction wikitable.");
  const tableEnd = wikitext.indexOf("\n|}", tableStart);
  const table = tableEnd === -1 ? wikitext.slice(tableStart) : wikitext.slice(tableStart, tableEnd);

  const rawRows = table.split(/\n\|-/).slice(1);
  const partials: PartialRecord[] = [];
  let currentYear: number | undefined;

  for (const chunk of rawRows) {
    const lines = chunk.split("\n");
    const firstLine = lines[0]?.trim() ?? "";
    const rowAttrs = /^[!|]/.test(firstLine) ? "" : firstLine;
    if (rowAttrs) lines.shift();

    const rawCells = parseCells(lines.join("\n"));
    if (!rawCells.length) continue;

    const cells = rawCells.map((cell) => cleanWikiCell(cell));
    if (cells.some((cell) => /^year$/i.test(cell))) continue;

    let cursor = 0;
    const rowYear = extractYear(cells[0] ?? "");
    if (rowYear !== undefined) {
      currentYear = rowYear;
      cursor = 1;
    }
    if (!currentYear) continue;

    const authorCell = cells[cursor];
    const rawTitleCell = rawCells[cursor + 1] ?? "";
    const titleCell = cells[cursor + 1];
    if (!authorCell || !titleCell) continue;
    if (/no award/i.test(authorCell) || /no award/i.test(titleCell)) continue;

    const isWinner =
      /background\s*:\s*#fff7c9|lightyellow|lemonchiffon/i.test(rowAttrs) ||
      /'''''/.test(rawTitleCell);

    const authors = normalizeAuthorList(cleanAuthor(authorCell));
    const title = cleanTitle(titleCell);
    if (!authors.length || !isLikelyTitle(title)) continue;

    addOrMerge(partials, {
      awardId: prize.id,
      awardName: prize.name,
      categoryId: category.id,
      categoryName: category.name,
      bookType: category.bookType ?? "fiction",
      year: currentYear,
      status: isWinner ? "winner" : "finalist",
      title,
      authors,
      sourceUrl: category.sourceUrl,
      sourceLabel: category.sourceLabel,
      sourceConfidence: category.sourceConfidence,
      notes: category.officialUrl ? `Official category URL: ${category.officialUrl}` : undefined,
    });
  }

  return normalizeCoWinners(partials);
}

function parseCells(rowBody: string) {
  const cells: string[] = [];
  let current: string[] = [];
  for (const line of rowBody.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^[!|]/.test(trimmed)) {
      if (current.length) cells.push(current.join("\n"));
      current = [trimmed.replace(/^[!|]\s*/, "")];
    } else if (current.length) {
      current.push(line);
    }
  }
  if (current.length) cells.push(current.join("\n"));
  return cells.map((cell) => cell.trim()).filter(Boolean);
}

function stripBalancedTemplate(input: string, templateName: string) {
  let result = input;
  let guard = 0;
  while (guard < 500) {
    guard += 1;
    const match = new RegExp(`\\{\\{\\s*${templateName}\\b`, "i").exec(result);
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

function extractYear(input: string) {
  const trimmed = cleanText(input);
  if (!/^(?:19|20)\d{2}\b/.test(trimmed)) return undefined;
  const match = trimmed.match(/\b((?:19|20)\d{2})\b/);
  return match ? Number(match[1]) : undefined;
}

function cleanAuthor(input: string) {
  return cleanText(
    input
      .replace(/\s*\((?:posthumous(?:ly)?|declined)\)\s*/gi, " ")
      .replace(/\s*\[\d+\]\s*/g, " "),
  );
}

function cleanTitle(input: string) {
  return cleanText(
    input
      .replace(/^"(.+)"$/, "$1")
      .replace(/\s*\((?:posthumous(?:ly)?|declined)\)\s*/gi, " ")
      .replace(/\s*\[\d+\]\s*/g, " "),
  );
}

function addOrMerge(records: PartialRecord[], record: PartialRecord) {
  const key = `${record.year}:${record.status}:${slugify(record.title)}`;
  const existing = records.find((item) => `${item.year}:${item.status}:${slugify(item.title)}` === key);
  if (!existing) {
    records.push(record);
    return;
  }
  existing.authors = [...new Set([...existing.authors, ...record.authors])];
}

function normalizeCoWinners(records: PartialRecord[]): RawAwardRecord[] {
  const winnersByYear = new Map<number, PartialRecord[]>();
  for (const record of records.filter((item) => item.status === "winner")) {
    winnersByYear.set(record.year, [...(winnersByYear.get(record.year) ?? []), record]);
  }
  return records.map((record) => {
    if (record.status !== "winner") return record;
    const winners = winnersByYear.get(record.year) ?? [];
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

  const records = parsePulitzerFictionRecords(prize, category, wikitext);
  records.sort((a, b) => b.year - a.year || (a.status === "finalist" ? 2 : 1) - (b.status === "finalist" ? 2 : 1) || a.title.localeCompare(b.title));

  if (!records.length) {
    throw new Error("Pulitzer Fiction parser returned 0 records.");
  }

  const byStatus = (status: RawAwardRecord["status"]) => records.filter((r) => r.status === status).length;
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/pulitzer-fiction.ts",
    source: category.sourceLabel,
    records: records.length,
    winners: byStatus("winner") + byStatus("co_winner"),
    finalists: byStatus("finalist"),
    yearRange: `${Math.min(...records.map((r) => r.year))}-${Math.max(...records.map((r) => r.year))}`,
  });

  console.log(
    `Imported ${records.length} Pulitzer Prize for Fiction records ` +
    `(${byStatus("winner")} winners, ${byStatus("co_winner")} co-winners, ${byStatus("finalist")} finalists).`,
  );
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
