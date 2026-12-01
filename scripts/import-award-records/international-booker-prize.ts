import fs from "node:fs/promises";
import { pathToFileURL } from "node:url";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import { languageCodeFromName } from "../../lib/book-language";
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

const PRIZE_ID = "international-booker-prize";
const CATEGORY_ID = "international-booker-prize";
const OUTPUT_FILE = "international-booker-prize.json";
const SOURCE_PAGE = "International_Booker_Prize";

type IntlBookerStatus = "winner" | "shortlist" | "longlist";
type PartialRecord = Omit<RawAwardRecord, "status"> & { status: IntlBookerStatus };

export function parseInternationalBookerRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  wikitext: string,
): RawAwardRecord[] {
  const sectionStart = wikitext.search(/==\s*Nominations\s+2016/i);
  if (sectionStart === -1) {
    throw new Error("Could not find International Booker Prize 2016–present nominations section.");
  }
  const section = wikitext.slice(sectionStart);
  const parts = section.split(/\n===\s*(\d{4})\s*===\s*\n/);
  const partials: PartialRecord[] = [];

  for (let i = 1; i < parts.length; i += 2) {
    const year = Number(parts[i]);
    const body = parts[i + 1] ?? "";
    if (!Number.isFinite(year) || year < 2016) continue;

    const tableStart = body.indexOf("{|");
    if (tableStart === -1) continue;
    const tableEnd = body.indexOf("\n|}", tableStart);
    const rawTable = tableEnd === -1 ? body.slice(tableStart) : body.slice(tableStart, tableEnd);
    const table = stripRefsAndNotes(rawTable);

    const rows = table.split(/\n\|-/).slice(1);
    let currentStatus: IntlBookerStatus = "longlist";

    for (const chunk of rows) {
      const rawCells = parseRowCells(chunk);
      if (!rawCells.length) continue;

      const plainCells = rawCells.map((cell) => wikiToPlainText(stripCellAttributes(cell)));
      if (plainCells.some((cell) => /^award$/i.test(cell) || /^author$/i.test(cell))) continue;

      let cursor = 0;
      const maybeStatus = parseStatus(plainCells[cursor] ?? "");
      if (maybeStatus) {
        currentStatus = maybeStatus;
        cursor += 1;
      }

      // Columns: [Award?], Author, Country, Language, Translator, Title, Publisher, [Judges?]
      const authorRaw = rawCells[cursor];
      const languageRaw = rawCells[cursor + 2];
      const translatorRaw = rawCells[cursor + 3];
      const titleRaw = rawCells[cursor + 4];
      const publisherRaw = rawCells[cursor + 5];
      if (!authorRaw || !titleRaw) continue;

      const authors = normalizeAuthorList(cleanAuthor(wikiToPlainText(stripCellAttributes(authorRaw))));
      const title = extractEnglishTitle(stripCellAttributes(titleRaw));
      const language = cleanLanguage(wikiToPlainText(stripCellAttributes(languageRaw ?? "")), year, title);
      const translators = normalizeAuthorList(cleanAuthor(wikiToPlainText(stripCellAttributes(translatorRaw ?? ""))));
      const publisher = cleanPublisher(wikiToPlainText(stripCellAttributes(publisherRaw ?? "")));
      if (!authors.length || !isLikelyTitle(title)) continue;

      addOrMerge(partials, {
        awardId: prize.id,
        awardName: prize.name,
        categoryId: category.id,
        categoryName: category.name,
        bookType: category.bookType ?? prize.bookType ?? "fiction",
        year,
        status: currentStatus,
        title,
        authors,
        ...(translators.length ? { translators } : {}),
        publisher: publisher || undefined,
        originalLanguage: language || undefined,
        englishEdition: {
          status: "confirmed",
          title,
        },
        sourceUrl: category.sourceUrl,
        sourceLabel: category.sourceLabel,
        sourceConfidence: category.sourceConfidence,
        notes: category.officialUrl ? `Official URL: ${category.officialUrl}` : undefined,
      });
    }
  }

  return normalizeCoWinners(partials);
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

function parseStatus(input: string): IntlBookerStatus | undefined {
  const lower = input.toLowerCase().trim();
  if (/^winner\b/.test(lower)) return "winner";
  if (/^shortlist\b/.test(lower)) return "shortlist";
  if (/^longlist\b/.test(lower)) return "longlist";
  return undefined;
}

function extractEnglishTitle(rawCell: string) {
  // International Booker tables list the English title followed by `<br>''{{small|Original Title}}''`.
  const firstSegment = rawCell.split(/<br\s*\/?>/i)[0] ?? rawCell;
  const plain = wikiToPlainText(firstSegment)
    .replace(/\[[a-z0-9]+\]/gi, "")
    .replace(/^["“](.+)["”]$/, "$1");
  return cleanText(plain);
}

function cleanAuthor(input: string) {
  return cleanText(
    input
      .replace(/\[[a-z0-9]+\]/gi, "")
      .replace(/\s*\([^)]*\)\s*$/g, "")
      .replace(/[*†‡]+$/g, ""),
  );
}

function cleanLanguage(input: string, year: number, title: string) {
  const cleaned = cleanText(input.replace(/\[[a-z0-9]+\]/gi, ""));
  if (!cleaned || /^(?:n\/a|—|-)$/i.test(cleaned)) return "";
  // Some rows name two languages ("Spanish and Catalan"); keep the first.
  const firstName = cleaned.split(/\s*(?:,|\/|\band\b)\s*/i)[0] ?? cleaned;
  const code = languageCodeFromName(firstName);
  if (!code) {
    throw new Error(
      `Unmapped language "${cleaned}" for ${year} "${title}". Add it to LANGUAGE_NAMES or LANGUAGE_NAME_ALIASES in lib/book-language.ts.`,
    );
  }
  return code;
}

function cleanPublisher(input: string) {
  const cleaned = cleanText(input.replace(/\[[a-z0-9]+\]/gi, ""));
  if (!cleaned || /^(?:n\/a|—|-)$/i.test(cleaned)) return "";
  return cleaned;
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
  if (record.translators?.length) {
    existing.translators = [...new Set([...(existing.translators ?? []), ...record.translators])];
  }
  if (!existing.publisher && record.publisher) existing.publisher = record.publisher;
  if (!existing.originalLanguage && record.originalLanguage) existing.originalLanguage = record.originalLanguage;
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
  if (status === "longlist") return 3;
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

  const records = parseInternationalBookerRecords(prize, category, wikitext);
  await writeRawAwardRecords(OUTPUT_FILE, records, {
    importer: "scripts/import-award-records/international-booker-prize.ts",
    source: category.sourceLabel,
    sourceUrl: category.sourceUrl,
    winners: records.filter((r) => r.status === "winner" || r.status === "co_winner").length,
    shortlisted: records.filter((r) => r.status === "shortlist").length,
    longlisted: records.filter((r) => r.status === "longlist").length,
    yearRange: records.length
      ? `${Math.min(...records.map((r) => r.year))}-${Math.max(...records.map((r) => r.year))}`
      : "none",
  });

  console.log(`Imported ${records.length} International Booker Prize records.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
