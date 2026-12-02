import { cleanText, stripCellAttributes, wikiToPlainText } from "./helpers";

export type ParsedWikiAwardRow = {
  year: number;
  author: string;
  title: string;
  result: string;
};

export function parseAwardRowsFromWikitable(wikitext: string): ParsedWikiAwardRow[] {
  const rows: ParsedWikiAwardRow[] = [];
  let currentYear: number | undefined;
  let currentResult = "";

  for (const rawRow of wikitext.split(/\n\|-/)) {
    const cells = parseRowCells(rawRow);
    if (cells.length < 2) continue;

    let cursor = 0;
    const maybeYear = parseYear(cells[cursor]);
    if (maybeYear) {
      currentYear = maybeYear;
      cursor += 1;
    }
    if (!currentYear) continue;

    const author = wikiToPlainText(cells[cursor] ?? "");
    const title = titleFromCell(cells[cursor + 1] ?? "");
    const explicitResult = wikiToPlainText(cells[cursor + 2] ?? "");
    if (/winner|finalist|shortlist/i.test(explicitResult)) currentResult = explicitResult;

    if (!author || !title || !currentResult) continue;
    rows.push({
      year: currentYear,
      author,
      title,
      result: currentResult,
    });
  }

  return rows;
}

function parseRowCells(row: string) {
  return row
    .split(/\n/)
    .map((line) => line.trim())
    .filter((line) => /^[!|]/.test(line) && !/^\|-/.test(line) && !/^\|}$/.test(line))
    .map((cell) => stripCellAttributes(cell.replace(/^[!|]\s*/, "")))
    .map((cell) => cleanText(cell))
    .filter((cell) => cell && !/^\{\|/.test(cell) && !/^!/.test(cell) && !/^\|}$/.test(cell));
}

function parseYear(cell: string) {
  const yearMatch = wikiToPlainText(cell).match(/\b(19|20)\d{2}\b/);
  return yearMatch ? Number(yearMatch[0]) : undefined;
}

function titleFromCell(cell: string) {
  const value = wikiToPlainText(cell);
  return cleanText(value.replace(/^''|''$/g, "").replace(/''/g, ""));
}

export type WikitableCell = {
  /** Raw cell wikitext with any leading cell attributes (style=, rowspan=, ...) removed. */
  text: string;
  /** True when the cell was written as a header cell (`!`), as row-header years usually are. */
  header: boolean;
};

export type WikitableRow = {
  /** Attributes written after `|-`, such as `style="background:#cddeff"`. */
  attributes: string;
  cells: WikitableCell[];
};

/** Removes comments, footnotes, and editorial notes that should never reach a title or author. */
export function stripWikiNotes(input: string) {
  let out = input
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref\b[^>]*\/>/gi, "")
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, "");
  for (const name of ["efn", "efn-ua", "efn-la", "refn", "notetag"]) {
    out = stripBalancedTemplate(out, name);
  }
  return out;
}

/** Returns the source of every `{| ... |}` table in the given wikitext (tables are not nested). */
export function extractWikitables(wikitext: string) {
  const tables: string[] = [];
  let cursor = 0;
  while (cursor < wikitext.length) {
    const start = wikitext.indexOf("{|", cursor);
    if (start === -1) break;
    const end = wikitext.indexOf("\n|}", start);
    tables.push(end === -1 ? wikitext.slice(start) : wikitext.slice(start, end));
    cursor = end === -1 ? wikitext.length : end + 3;
  }
  return tables;
}

/**
 * Splits one wikitable into rows of cells. Handles one-cell-per-line and inline
 * `||` / `!!` cells, and keeps empty cells so column positions stay stable.
 * The header row is returned like any other row; callers skip it.
 */
export function parseWikitableRows(table: string): WikitableRow[] {
  const rows: WikitableRow[] = [];
  for (const chunk of table.split(/\n\|-/).slice(1)) {
    const lines = chunk.split("\n");
    const attributes = (lines.shift() ?? "").trim();
    const cells: WikitableCell[] = [];
    let current: WikitableCell | undefined;
    for (const rawLine of lines) {
      const trimmed = rawLine.trim();
      if (/^\|[}+]/.test(trimmed)) {
        if (current) cells.push(current);
        current = undefined;
        continue;
      }
      if (/^[!|]/.test(trimmed)) {
        if (current) cells.push(current);
        const header = trimmed.startsWith("!");
        const parts = splitInlineCells(trimmed.slice(1), header ? "!!" : "||");
        const expanded = header ? parts.flatMap((part) => splitInlineCells(part, "||")) : parts;
        current = { text: stripCellAttributes(expanded.shift() ?? ""), header };
        for (const part of expanded) {
          cells.push(current);
          current = { text: stripCellAttributes(part), header };
        }
      } else if (current) {
        current.text = `${current.text}\n${rawLine}`;
      }
    }
    if (current) cells.push(current);
    rows.push({ attributes, cells: cells.map((cell) => ({ ...cell, text: cell.text.trim() })) });
  }
  return rows;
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
      parts.push(input.slice(start, i));
      start = i + 2;
      i += 1;
    }
  }
  parts.push(input.slice(start));
  return parts.map((part) => part.trim());
}

function stripBalancedTemplate(input: string, templateName: string) {
  const pattern = new RegExp(`\\{\\{\\s*${templateName.replace(/-/g, "\\-")}\\s*[|}]`, "i");
  let result = input;
  for (let guard = 0; guard < 500; guard += 1) {
    const match = pattern.exec(result);
    if (!match) break;
    const idx = match.index;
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
