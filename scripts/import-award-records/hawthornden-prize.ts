import { pathToFileURL } from "node:url";
import { type PrizeRow, rowFromCells, runWikipediaPrizeImport } from "./mixed-form-records";
import { extractWikitableSources, extractYear, findColumn, parseWikitableGrid } from "./wikitable-grid";

/**
 * Hawthornden Prize (1919-), Britain's oldest literary prize, for "imaginative literature".
 * Winners only. The Wikipedia "Awards" table has Year, Author, Title, Ref. columns.
 */
export function extractHawthorndenRows(wikitext: string): PrizeRow[] {
  const rows: PrizeRow[] = [];
  for (const source of extractWikitableSources(wikitext)) {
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
    prizeId: "hawthornden-prize",
    categoryId: "hawthornden-prize",
    outputFile: "hawthornden-prize.json",
    importer: "scripts/import-award-records/hawthornden-prize.ts",
    sourcePage: "Hawthornden_Prize",
    extract: extractHawthorndenRows,
    minimumSourceRows: 80,
  }).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
