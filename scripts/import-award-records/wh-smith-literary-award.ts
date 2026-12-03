import { pathToFileURL } from "node:url";
import { type PrizeRow, rowFromCells, runWikipediaPrizeImport } from "./mixed-form-records";
import { extractWikitableSources, extractYear, findColumn, parseWikitableGrid } from "./wikitable-grid";

/**
 * W. H. Smith Literary Award (1959-2005). Winners only, from the "Winners" table (Year, Author,
 * Title). The separate children's Mind-Boggling Book Award table on the same page is skipped.
 */
export function extractWhSmithRows(wikitext: string): PrizeRow[] {
  const rows: PrizeRow[] = [];
  for (const source of extractWikitableSources(wikitext)) {
    if (!/^winners$/i.test(source.heading)) continue;
    const table = parseWikitableGrid(source);
    const yearCol = findColumn(table.headers, /^year$/);
    const authorCol = findColumn(table.headers, /^author/);
    const titleCol = findColumn(table.headers, /^title/);
    if (yearCol < 0 || authorCol < 0 || titleCol < 0) continue;
    for (const row of table.rows) {
      const year = extractYear(row.cells[yearCol]?.text ?? "");
      if (!year) continue;
      const parsed = rowFromCells(year, row.cells[authorCol], row.cells[titleCol], "winner");
      if (parsed) rows.push(parsed);
    }
  }
  return rows;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  runWikipediaPrizeImport({
    prizeId: "wh-smith-literary-award",
    categoryId: "wh-smith-literary-award",
    outputFile: "wh-smith-literary-award.json",
    importer: "scripts/import-award-records/wh-smith-literary-award.ts",
    sourcePage: "WH_Smith_Literary_Award",
    extract: extractWhSmithRows,
    minimumSourceRows: 45,
  }).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
