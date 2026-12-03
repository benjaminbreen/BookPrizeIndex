import { pathToFileURL } from "node:url";
import { wikiToPlainText } from "./helpers";
import { type PrizeRow, runWikipediaPrizeImport } from "./mixed-form-records";
import { cleanTitleText } from "./wikitable-grid";
import { wikiLinkTarget } from "./wiki-book-form";

/**
 * Guardian Fiction Prize (1965-1998). Winners only, from the bulleted "Winners" list:
 * `*1979: [[Author]], ''[[Title]]'' and [[Author]], ''[[Title]]''`.
 */
export function extractGuardianFictionRows(wikitext: string): PrizeRow[] {
  const start = wikitext.search(/==\s*Winners\s*==/i);
  if (start === -1) throw new Error("Could not find the Guardian Fiction Prize winners section.");
  const section = wikitext.slice(start).split(/\n==[^=]/)[0];
  const rows: PrizeRow[] = [];
  for (const line of section.split("\n")) {
    const match = line.match(/^\*\s*(\d{4})\s*:\s*(.+)$/);
    if (!match) continue;
    const year = Number(match[1]);
    // Each winner is "Author, ''Title''"; ties are joined with " and ".
    for (const entry of match[2].matchAll(/(.+?),\s*''(.+?)''(?:\s+and\s+|\s*$)/g)) {
      const authorRaw = entry[1].trim();
      const titleRaw = entry[2].trim();
      const title = cleanTitleText(wikiToPlainText(titleRaw));
      const titleTarget = wikiLinkTarget(titleRaw);
      const authorTarget = wikiLinkTarget(authorRaw);
      rows.push({
        year,
        title,
        authors: [wikiToPlainText(authorRaw)],
        status: "winner",
        rawTitle: titleRaw,
        ...(titleTarget ? { titleTarget } : {}),
        ...(authorTarget ? { authorTarget } : {}),
      });
    }
  }
  return rows;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  runWikipediaPrizeImport({
    prizeId: "guardian-fiction-prize",
    categoryId: "guardian-fiction-prize",
    outputFile: "guardian-fiction-prize.json",
    importer: "scripts/import-award-records/guardian-fiction-prize.ts",
    sourcePage: "Guardian_Fiction_Prize",
    extract: extractGuardianFictionRows,
    fixedBookType: "fiction",
    minimumSourceRows: 34,
  }).catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
