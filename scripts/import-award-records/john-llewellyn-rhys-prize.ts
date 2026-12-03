import { pathToFileURL } from "node:url";
import { slugify } from "./helpers";
import { type PrizeRow, rowFromCells, runWikipediaPrizeImport } from "./mixed-form-records";
import { cleanCellText, extractWikitableSources, extractYear, findColumn, parseWikitableGrid } from "./wikitable-grid";

/**
 * John Llewellyn Rhys Prize (1942-2010), for a writer under 35. The page has two tables:
 * winners 1942-1999, then winners and shortlists 2000-2010 with a Result column. The 2006/7
 * cycle is recorded under 2006. A book listed twice in one year keeps its best status.
 */
export function extractRhysRows(wikitext: string): PrizeRow[] {
  const rows: PrizeRow[] = [];
  for (const source of extractWikitableSources(wikitext)) {
    if (!/^winners/i.test(source.heading)) continue;
    const table = parseWikitableGrid(source);
    const yearCol = findColumn(table.headers, /^year$/);
    const authorCol = findColumn(table.headers, /^author/);
    const titleCol = findColumn(table.headers, /^title/);
    const resultCol = findColumn(table.headers, /^result/);
    if (yearCol < 0 || authorCol < 0 || titleCol < 0) continue;
    for (const row of table.rows) {
      const yearText = cleanCellText(row.cells[yearCol]?.text ?? "");
      const year = extractYear(yearText);
      if (!year) continue;
      const result = resultCol >= 0 ? cleanCellText(row.cells[resultCol]?.text ?? "") : "Winner";
      const status = /^winner/i.test(result) ? "winner" : "shortlist";
      const note = /^\d{4}\/\d{1,2}$/.test(yearText) ? `The source gives the award year as ${yearText}.` : undefined;
      const parsed = rowFromCells(year, row.cells[authorCol], row.cells[titleCol], status, note ? { note } : {});
      if (parsed) rows.push(parsed);
    }
  }
  const best = new Map<string, PrizeRow>();
  for (const row of rows) {
    const key = `${row.year}:${slugify(row.title)}`;
    const previous = best.get(key);
    if (!previous || (previous.status !== "winner" && row.status === "winner")) best.set(key, row);
  }
  return [...best.values()];
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  runWikipediaPrizeImport({
    prizeId: "john-llewellyn-rhys-prize",
    categoryId: "john-llewellyn-rhys-prize",
    outputFile: "john-llewellyn-rhys-prize.json",
    importer: "scripts/import-award-records/john-llewellyn-rhys-prize.ts",
    sourcePage: "John_Llewellyn_Rhys_Prize",
    extract: extractRhysRows,
    minimumSourceRows: 100,
  }).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
