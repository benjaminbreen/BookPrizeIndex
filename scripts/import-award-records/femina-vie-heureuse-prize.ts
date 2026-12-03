import { pathToFileURL } from "node:url";
import { type PrizeRow, rowFromCells, runWikipediaPrizeImport } from "./mixed-form-records";
import { extractWikitableSources, extractYear, findColumn, parseWikitableGrid } from "./wikitable-grid";

/**
 * Femina–Vie Heureuse Prize (1920-1939), the English counterpart of the Prix Femina.
 * Winners only, from the "Femina–Vie Heureuse" table (Year, Title, Author) in the Prix Femina article.
 */
export function extractFeminaVieHeureuseRows(wikitext: string): PrizeRow[] {
  const rows: PrizeRow[] = [];
  for (const source of extractWikitableSources(wikitext)) {
    if (!/vie heureuse/i.test(source.heading)) continue;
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
    prizeId: "femina-vie-heureuse-prize",
    categoryId: "femina-vie-heureuse-prize",
    outputFile: "femina-vie-heureuse-prize.json",
    importer: "scripts/import-award-records/femina-vie-heureuse-prize.ts",
    sourcePage: "Prix_Femina",
    extract: extractFeminaVieHeureuseRows,
    minimumSourceRows: 20,
  }).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
