import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseArthurCClarkeAwardRecords } from "./arthur-c-clarke-award";

const prize: PrizeRegistryEntry = {
  id: "arthur-c-clarke-award",
  name: "Arthur C. Clarke Award",
  awardType: "award",
  scope: "subject",
  bookType: "fiction",
  organization: "British Science Fiction Association / Science Fiction Foundation / Sci-Fi-London",
  geography: "United Kingdom",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "arthur-c-clarke-award-novel",
  name: "Science Fiction Novel",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/Arthur_C._Clarke_Award",
  sourceLabel: "Wikipedia: Arthur C. Clarke Award",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const fixture = `
==Winners and nominees==
{| class="sortable wikitable" style="width:85%; margin:1em auto 1em auto;"
|+ {{sronly|Winners and nominees}}
|-
! style="width:7%;" scope="col"|Year
! style="width:25%;" scope="col"|Author
! style="width:35%;" scope="col"|Novel
! style="width:25%;" scope="col"|Publisher
! style="width:7%;" scope="col" class="unsortable"|{{ref heading}}
|- style="background:lightyellow;"
! scope="rowgroup" rowspan="2" style="text-align:center; font-weight:normal;"| [[1986 in literature|1987]]
| {{sortname|Margaret|Atwood}}* || ''{{sort|Handmaid's Tale|[[The Handmaid's Tale]]}}'' || [[McClelland & Stewart]]
| style="text-align:center;"| <ref name="Loc87"/>
|-
| {{sortname|Josephine|Saxton|nolink=}}|| ''Queen of the States'' || {{sort|Women's Press|The Women's Press}}
| style="text-align:center;"| <ref name="Loc87"/>

|-style="background:lightyellow;"
!rowspan=2 style=font-weight:normal|[[2025 in literature|2026]]
|{{sortname|E. J.|Swift}}* || ''[[When There Are Wolves Again]]'' || Arcadia
| style="text-align:center;"| <ref name="Loc26"/>
|-
|[[qntm]]  || ''[[There Is No Antimemetics Division]]'' || [[Del Rey Books|Del Rey]]
| style="text-align:center;"| <ref name="Loc26" />
|}
`;

test("Clarke parser reads presentation years, starred winners, and unlinked or bare author names", () => {
  const records = parseArthurCClarkeAwardRecords(prize, category, fixture);
  assert.deepEqual(
    records.map((record) => [record.year, record.status, record.title, record.authors.join("; "), record.publisher]),
    [
      [2026, "winner", "When There Are Wolves Again", "E. J. Swift", "Arcadia"],
      [2026, "shortlist", "There Is No Antimemetics Division", "qntm", "Del Rey"],
      [1987, "winner", "The Handmaid's Tale", "Margaret Atwood", "McClelland & Stewart"],
      [1987, "shortlist", "Queen of the States", "Josephine Saxton", "The Women's Press"],
    ],
  );
});
