import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry, RawAwardRecord } from "../../lib/award-records";
import { cleanText, normalizeAuthorList, slugify, wikiToPlainText } from "./helpers";

/**
 * Rowspan- and colspan-aware wikitable parser.
 *
 * Award tables on Wikipedia usually put the year (and often the result) in a
 * cell that spans several rows. Splitting rows naively then shifts every later
 * cell one column to the left. This parser expands spanned cells into each row
 * they cover, so a column index always means the same header.
 */

export type WikiGridCell = {
  /** Cell content with attributes removed and references stripped, still in wiki markup. */
  raw: string;
  /** Plain text of the cell. */
  text: string;
  header: boolean;
  attrs: string;
  /** True when this cell was carried down from a rowspan in an earlier row. */
  spanned: boolean;
};

export type WikiGridRow = {
  /** Attributes on the `|-` line that opened the row, e.g. `style="background:lightyellow;"`. */
  attrs: string;
  cells: WikiGridCell[];
};

export type WikiGridTable = {
  caption: string;
  /** The nearest `==` heading above the table. */
  heading: string;
  /** Lower-cased plain-text header labels. */
  headers: string[];
  rows: WikiGridRow[];
};

export type WikitableSource = { text: string; heading: string };

/** Return each top-level `{| ... |}` table on the page with the heading above it. */
export function extractWikitableSources(wikitext: string): WikitableSource[] {
  const tables: WikitableSource[] = [];
  const lines = wikitext.split("\n");
  let heading = "";
  let depth = 0;
  let buffer: string[] = [];
  let bufferHeading = "";

  for (const line of lines) {
    const trimmed = line.trim();
    if (depth === 0) {
      const headingMatch = trimmed.match(/^(={2,6})\s*(.+?)\s*\1\s*$/);
      if (headingMatch) heading = wikiToPlainText(headingMatch[2]);
    }
    if (trimmed.startsWith("{|")) {
      if (depth === 0) {
        buffer = [];
        bufferHeading = heading;
      }
      depth += 1;
    }
    if (depth > 0) buffer.push(line);
    if (trimmed.startsWith("|}") && depth > 0) {
      depth -= 1;
      if (depth === 0) tables.push({ text: buffer.join("\n"), heading: bufferHeading });
    }
  }
  return tables;
}

/** Remove footnotes, explanatory notes, and comments that would otherwise leak `|` into cells. */
export function stripWikiNotes(input: string) {
  let out = input
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref\b[^>]*\/>/gi, "")
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, "");
  for (const name of ["efn", "notetag", "note label", "refn", "ref label", "cn", "citation needed"]) {
    out = stripBalancedTemplate(out, name);
  }
  return out;
}

export function stripBalancedTemplate(input: string, templateName: string) {
  const pattern = new RegExp(`\\{\\{\\s*${templateName.replace(/ /g, "[ _]")}\\s*(?=[|}])`, "i");
  let result = input;
  for (let guard = 0; guard < 2000; guard += 1) {
    const match = pattern.exec(result);
    if (!match) break;
    const start = match.index;
    let depth = 0;
    let end = -1;
    for (let i = start; i < result.length - 1; i += 1) {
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
    result = `${result.slice(0, start)}${result.slice(end)}`;
  }
  return result;
}

type ExplicitCell = { content: string; attrs: string; header: boolean };

export function parseWikitableGrid(source: WikitableSource | string): WikiGridTable {
  const { text, heading } = typeof source === "string" ? { text: source, heading: "" } : source;
  const lines = stripWikiNotes(text).split("\n");

  let caption = "";
  const explicitRows: Array<{ attrs: string; cells: ExplicitCell[] }> = [];
  let current: { attrs: string; cells: ExplicitCell[] } = { attrs: "", cells: [] };
  let openCell: ExplicitCell | undefined;
  let nestedDepth = 0;

  const flushRow = () => {
    if (current.cells.length) explicitRows.push(current);
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Keep nested tables inside the cell that contains them.
    if (line.startsWith("{|") && openCell) {
      nestedDepth += 1;
      openCell.content += `\n${rawLine}`;
      continue;
    }
    if (nestedDepth > 0) {
      if (line.startsWith("|}")) nestedDepth -= 1;
      if (openCell) openCell.content += `\n${rawLine}`;
      continue;
    }

    if (line.startsWith("{|")) continue;
    if (line.startsWith("|}")) break;
    if (line.startsWith("|+")) {
      caption = wikiToPlainText(splitAttributes(line.slice(2)).content);
      openCell = undefined;
      continue;
    }
    if (line.startsWith("|-")) {
      flushRow();
      current = { attrs: line.slice(2).trim(), cells: [] };
      openCell = undefined;
      continue;
    }
    if (line.startsWith("!") || line.startsWith("|")) {
      const header = line.startsWith("!");
      const body = header ? line.replace(/^!+/, "") : line.slice(1);
      const parts = splitInlineCells(body, header);
      for (const part of parts) {
        const { attrs, content } = splitAttributes(part);
        openCell = { content, attrs, header };
        current.cells.push(openCell);
      }
      continue;
    }
    if (openCell) openCell.content += `\n${rawLine}`;
  }
  flushRow();

  // Header labels come from the leading all-header rows.
  const headers: string[] = [];
  let firstDataRow = 0;
  for (; firstDataRow < explicitRows.length; firstDataRow += 1) {
    const row = explicitRows[firstDataRow];
    if (!row.cells.every((cell) => cell.header)) break;
    if (row.cells.some((cell) => readSpan(cell.attrs, "rowspan") > 1)) break;
    if (headers.length) continue;
    for (const cell of row.cells) {
      const label = wikiToPlainText(cell.content).toLowerCase();
      for (let i = 0; i < readSpan(cell.attrs, "colspan"); i += 1) headers.push(label);
    }
  }

  const rows: WikiGridRow[] = [];
  const pending: Array<{ cell: WikiGridCell; remaining: number } | undefined> = [];

  for (const explicit of explicitRows.slice(firstDataRow)) {
    const cells: WikiGridCell[] = [];
    let column = 0;
    const takePending = () => {
      while (pending[column] && pending[column]!.remaining > 0) {
        const carried = pending[column]!;
        cells[column] = { ...carried.cell, spanned: true };
        carried.remaining -= 1;
        column += 1;
      }
    };

    for (const cell of explicit.cells) {
      takePending();
      const gridCell: WikiGridCell = {
        raw: cell.content.trim(),
        text: wikiToPlainText(dropEmptyNameParams(cell.content)),
        header: cell.header,
        attrs: cell.attrs,
        spanned: false,
      };
      const colspan = readSpan(cell.attrs, "colspan");
      const rowspan = readSpan(cell.attrs, "rowspan");
      for (let offset = 0; offset < colspan; offset += 1) {
        cells[column] = offset === 0 ? gridCell : { ...gridCell, spanned: true };
        pending[column] = rowspan > 1 ? { cell: gridCell, remaining: rowspan - 1 } : undefined;
        column += 1;
      }
    }
    // Trailing spanned cells after the last explicit cell.
    for (; column < pending.length; column += 1) {
      const carried = pending[column];
      if (carried && carried.remaining > 0) {
        cells[column] = { ...carried.cell, spanned: true };
        carried.remaining -= 1;
      }
    }

    rows.push({
      attrs: explicit.attrs,
      cells: Array.from({ length: cells.length }, (_, index) => cells[index] ?? emptyCell()),
    });
  }

  return { caption, heading, headers, rows };
}

/** Find a column by header label; returns -1 when none matches. */
export function findColumn(headers: string[], pattern: RegExp) {
  return headers.findIndex((header) => pattern.test(header));
}

export function extractYear(input: string) {
  const match = input.match(/\b(1[89]\d{2}|20\d{2})\b/);
  return match ? Number(match[0]) : undefined;
}

/** Row background colors Wikipedia award lists use to mark winners. */
export function hasWinnerBackground(attrs: string) {
  return /background(?:-color)?\s*:\s*(?:lightyellow|#faeb86|#cddeff|#ccccff|#b0c4de|gold)/i.test(attrs);
}

// `{{sortname|E. L.|Doctorow|last=|first=}}` would otherwise render as an empty name.
function dropEmptyNameParams(input: string) {
  return input.replace(/\|\s*(?:first|last)\s*=\s*(?=\||\}\})/gi, "");
}

function emptyCell(): WikiGridCell {
  return { raw: "", text: "", header: false, attrs: "", spanned: false };
}

function readSpan(attrs: string, name: "rowspan" | "colspan") {
  const match = attrs.match(new RegExp(`\\b${name}\\s*=\\s*["']?\\s*(\\d+)`, "i"));
  const value = match ? Number(match[1]) : 1;
  return Number.isFinite(value) && value > 0 ? value : 1;
}

const ATTRIBUTE_RUN = /^\s*(?:[a-z][a-z0-9-]*\s*=\s*(?:"[^"]*"?|'[^']*'?|[^\s"'|]+)\s*)+$/i;

function splitAttributes(cell: string): { attrs: string; content: string } {
  const index = findTopLevelPipe(cell);
  if (index === -1) return { attrs: "", content: cell.trim() };
  const before = cell.slice(0, index);
  if (!ATTRIBUTE_RUN.test(before)) return { attrs: "", content: cell.trim() };
  return { attrs: before.trim(), content: cell.slice(index + 1).trim() };
}

function findTopLevelPipe(input: string) {
  let link = 0;
  let template = 0;
  for (let i = 0; i < input.length; i += 1) {
    const pair = input.slice(i, i + 2);
    if (pair === "[[") { link += 1; i += 1; continue; }
    if (pair === "]]" && link > 0) { link -= 1; i += 1; continue; }
    if (pair === "{{") { template += 1; i += 1; continue; }
    if (pair === "}}" && template > 0) { template -= 1; i += 1; continue; }
    if (input[i] === "|" && link === 0 && template === 0) {
      if (input[i + 1] === "|") return -1;
      return i;
    }
  }
  return -1;
}

function splitInlineCells(input: string, header: boolean) {
  const parts: string[] = [];
  let start = 0;
  let link = 0;
  let template = 0;
  for (let i = 0; i < input.length; i += 1) {
    const pair = input.slice(i, i + 2);
    if (pair === "[[") { link += 1; i += 1; continue; }
    if (pair === "]]" && link > 0) { link -= 1; i += 1; continue; }
    if (pair === "{{") { template += 1; i += 1; continue; }
    if (pair === "}}" && template > 0) { template -= 1; i += 1; continue; }
    if (link === 0 && template === 0 && (pair === "||" || (header && pair === "!!"))) {
      parts.push(input.slice(start, i));
      start = i + 2;
      i += 1;
    }
  }
  parts.push(input.slice(start));
  return parts.map((part) => part.trim());
}

/** Strip bracketed footnote markers and winner/annotation symbols from plain cell text. */
export function cleanCellText(input: string) {
  return cleanText(input.replace(/\[\s*(?:\d+|[a-z])\s*\]/gi, "").replace(/[*†‡§¶]+/g, ""));
}

/** Plain text of an author cell, keeping line breaks between names as separators. */
export function authorCellText(cell: WikiGridCell | undefined) {
  if (!cell) return "";
  return cleanCellText(wikiToPlainText(dropEmptyNameParams(cell.raw.replace(/<br\s*\/?>/gi, " and "))));
}

/**
 * Split an author cell such as "Han Kang, translated by e. yaewon and Paige Aniyah Morris"
 * into authors and translators. Pen-name notes like "(as T. Kingfisher)" are dropped.
 */
export function splitAuthorsAndTranslators(input: string) {
  const cleaned = cleanCellText(input).replace(/\s*\((?:as|writing as)\s+[^)]+\)/gi, "");
  const match = cleaned.match(/^(.*?)[,;]?\s*\(?\btrans(?:lated|lation)?\.?\s+by\s+([^)]+)\)?\s*$/i);
  const authorPart = match ? match[1] : cleaned;
  const translatorPart = match ? match[2] : "";
  return {
    authors: normalizeAuthorList(authorPart).map(cleanName).filter(Boolean),
    translators: translatorPart ? normalizeAuthorList(translatorPart).map(cleanName).filter(Boolean) : [],
  };
}

function cleanName(input: string) {
  return cleanText(input.replace(/^[,\s]+|[,\s]+$/g, ""));
}

export function cleanTitleText(input: string) {
  return cleanCellText(input).replace(/^["“'](.+)["”']$/, "$1").trim();
}

export type GridAwardEntry = {
  year: number;
  status: RawAwardRecord["status"];
  title: string;
  authors: string[];
  translators?: string[];
  publisher?: string;
  /** Overrides the category source for rows taken from a different page (e.g. an official longlist). */
  source?: Pick<RawAwardRecord, "sourceUrl" | "sourceLabel" | "sourceConfidence">;
};

const STATUS_RANK: Record<RawAwardRecord["status"], number> = {
  winner: 1,
  co_winner: 1,
  finalist: 2,
  shortlist: 2,
  honorable_mention: 3,
  commended: 3,
  longlist: 4,
  unknown: 9,
};

/**
 * Turn parsed table entries into raw award records: rows for the same year and
 * title merge (co-authors listed on separate rows keep the best status), and a
 * year with more than one winning title marks each as a co-winner.
 */
export function finalizeAwardRecords(
  prize: PrizeRegistryEntry,
  category: PrizeCategoryRegistryEntry,
  entries: GridAwardEntry[],
): RawAwardRecord[] {
  const merged = new Map<string, GridAwardEntry>();
  for (const entry of entries) {
    const key = `${entry.year}:${slugify(entry.title)}`;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { ...entry, authors: [...entry.authors], translators: [...(entry.translators ?? [])] });
      continue;
    }
    if (STATUS_RANK[entry.status] < STATUS_RANK[existing.status]) existing.status = entry.status;
    existing.authors = [...new Set([...existing.authors, ...entry.authors])];
    existing.translators = [...new Set([...(existing.translators ?? []), ...(entry.translators ?? [])])];
    if (!existing.publisher && entry.publisher) existing.publisher = entry.publisher;
  }

  const winnersByYear = new Map<number, number>();
  for (const entry of merged.values()) {
    if (entry.status === "winner" || entry.status === "co_winner") {
      winnersByYear.set(entry.year, (winnersByYear.get(entry.year) ?? 0) + 1);
    }
  }

  const bookType = category.bookType ?? prize.bookType;
  return [...merged.values()]
    .map((entry): RawAwardRecord => {
      const status = entry.status === "winner" && (winnersByYear.get(entry.year) ?? 0) > 1 ? "co_winner" : entry.status;
      return {
        awardId: prize.id,
        awardName: prize.name,
        categoryId: category.id,
        categoryName: category.name,
        ...(bookType ? { bookType } : {}),
        year: entry.year,
        status,
        title: entry.title,
        authors: entry.authors,
        ...(entry.translators?.length ? { translators: entry.translators } : {}),
        ...(entry.publisher ? { publisher: entry.publisher } : {}),
        sourceUrl: entry.source?.sourceUrl ?? category.sourceUrl,
        sourceLabel: entry.source?.sourceLabel ?? category.sourceLabel,
        sourceConfidence: entry.source?.sourceConfidence ?? category.sourceConfidence,
        ...(category.officialUrl ? { notes: `Official URL: ${category.officialUrl}` } : {}),
      };
    })
    .sort((a, b) => b.year - a.year || STATUS_RANK[a.status] - STATUS_RANK[b.status] || a.title.localeCompare(b.title));
}

export function summarizeRecords(records: RawAwardRecord[]) {
  const years = records.map((record) => record.year);
  const counts: Record<string, number> = {};
  for (const record of records) counts[record.status] = (counts[record.status] ?? 0) + 1;
  return {
    records: records.length,
    statuses: counts,
    yearRange: years.length ? `${Math.min(...years)}-${Math.max(...years)}` : "none",
  };
}

/**
 * First publisher in a cell such as "[[Tor Books]], [[Orbit Books|Orbit UK]]".
 * Commas inside links (e.g. "[[Farrar, Straus and Giroux|MCD]]") do not split.
 */
export function firstPublisher(cell: WikiGridCell | undefined) {
  if (!cell?.raw) return "";
  const raw = cell.raw;
  let depth = 0;
  let end = raw.length;
  for (let i = 0; i < raw.length; i += 1) {
    const pair = raw.slice(i, i + 2);
    if (pair === "[[" || pair === "{{") { depth += 1; i += 1; continue; }
    if ((pair === "]]" || pair === "}}") && depth > 0) { depth -= 1; i += 1; continue; }
    if (depth === 0 && (raw[i] === "," || raw.slice(i, i + 3).toLowerCase() === "<br")) {
      end = i;
      break;
    }
  }
  const text = cleanCellText(wikiToPlainText(raw.slice(0, end)));
  return /^(?:n\/a|—|–|-|unknown)$/i.test(text) ? "" : text;
}

/**
 * Parse "Year | Author | Novel | Publisher" tables where winners carry an
 * asterisk after the author (and usually a highlighted row) and every other row
 * is a nominee. Co-authors listed on their own row under a spanned title merge
 * into one record.
 */
export function parseStarredNovelTable(
  table: WikiGridTable,
  options: { titleHeader: RegExp; nomineeStatus: RawAwardRecord["status"] },
): GridAwardEntry[] {
  const yearColumn = findColumn(table.headers, /^year/);
  const authorColumn = findColumn(table.headers, /^author/);
  const titleColumn = findColumn(table.headers, options.titleHeader);
  const publisherColumn = findColumn(table.headers, /^publish/);
  if (yearColumn < 0 || authorColumn < 0 || titleColumn < 0) {
    throw new Error(`Table is missing year/author/title columns: ${table.headers.join(" | ")}`);
  }

  const entries: GridAwardEntry[] = [];
  for (const row of table.rows) {
    const year = extractYear(row.cells[yearColumn]?.text ?? "");
    const authorCell = row.cells[authorColumn];
    if (!year || !authorCell || authorCell.spanned) continue;
    const authorPlain = wikiToPlainText(authorCell.raw);
    if (/^no award/i.test(authorPlain)) continue;
    const title = cleanTitleText(row.cells[titleColumn]?.text ?? "");
    const { authors, translators } = splitAuthorsAndTranslators(authorCellText(authorCell));
    if (!authors.length || !/[a-z0-9]/i.test(title) || /^no award$/i.test(title)) continue;
    const starred = /\*\s*$/.test(authorPlain.replace(/\s*\([^)]*\)\s*$/, ""));
    entries.push({
      year,
      status: starred || hasWinnerBackground(row.attrs) ? "winner" : options.nomineeStatus,
      title,
      authors,
      translators,
      publisher: firstPublisher(row.cells[publisherColumn]) || undefined,
    });
  }
  return entries;
}
