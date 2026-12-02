import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseNebulaAwardRecords } from "./nebula-award";

const prize: PrizeRegistryEntry = {
  id: "nebula-award",
  name: "Nebula Award",
  awardType: "major_award",
  scope: "subject",
  bookType: "fiction",
  organization: "Science Fiction and Fantasy Writers Association",
  geography: "United States",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "nebula-best-novel",
  name: "Best Novel",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/Nebula_Award_for_Best_Novel",
  sourceLabel: "Wikipedia: Nebula Award for Best Novel",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const fixture = `
== Winners and nominees ==
{{legend|lightyellow|Winners and joint winners|text=*|size=90%|border=#aaa solid 1px}}

{| class="wikitable sortable" width="85%" style="margin: 1em auto 1em auto"
|+ {{sronly|Winners and nominees}}
|-
! width="7%" scope="col"|Year
! width="28%" scope="col"|Author
! width="35%" scope="col"|Novel
! width="26%" scope="col"|Publisher or publication
! width="4%" scope="col" class="unsortable"|{{Ref heading}}
|- style="background:lightyellow;"
!scope="rowgroup" align="center" rowspan="3" style="font-weight:normal;"| [[1965 in literature|1965]]
| {{sortname|Frank|Herbert}}* || ''[[Dune (novel)|Dune]]'' || [[Chilton Company]]
|align="center"| <ref name="Loc66"/>
|-
| {{sortname|Theodore L.|Thomas}}
|rowspan="2"| {{sort|Clone|[[The Clone (novel)|''The Clone'']]}}
|rowspan="2"| [[Berkley Books]]
|rowspan="2" align="center"| <ref name="Loc66"/>
|-
| {{sortname|Kate|Wilhelm}}
|- style="background:lightyellow;"
!!scope="rowgroup" align="center" rowspan="3" style="font-weight:normal;"| [[1966 in literature|1966]]
| {{sortname|Samuel R.|Delany}}* || ''[[Babel-17]]'' || [[Ace Books]]
|align="center"| <ref name="Loc67"/>
|- style="background:lightyellow;"
| {{sortname|Daniel|Keyes}}* || ''[[Flowers for Algernon]]'' || [[Harcourt (publisher)|Harcourt]]
|align="center"| <ref name="Loc67"/>
|-
| {{sortname|Robert A.|Heinlein}} || {{sort|Moon Is a Harsh Mistress|''[[The Moon Is a Harsh Mistress]]''}} || [[Putnam Publishing Group]]
|align="center"| <ref name="Loc67"/>
|-  style="background:lightyellow;"
! scope="rowgroup" align="center" rowspan="2" style="font-weight:normal;| [[2022 in literature|2022]]
|{{sortname|R. F.|Kuang}}* || ''[[Babel, or the Necessity of Violence|Babel: Or the Necessity of Violence]]'' || [[Harper Voyager]]
|-
|{{sortname|Ray|Nayler}}|| {{sort|Mountain in the Sea|''[[The Mountain in the Sea]]''}} || [[Farrar, Straus and Giroux|MCD]], [[Weidenfeld & Nicolson]]
|}
`;

test("Nebula parser merges co-authors on spanned rows, marks ties as co-winners, and keeps the first publisher", () => {
  const records = parseNebulaAwardRecords(prize, category, fixture);
  assert.deepEqual(
    records.map((record) => [record.year, record.status, record.title, record.authors.join("; "), record.publisher]),
    [
      [2022, "winner", "Babel: Or the Necessity of Violence", "R. F. Kuang", "Harper Voyager"],
      [2022, "finalist", "The Mountain in the Sea", "Ray Nayler", "MCD"],
      [1966, "co_winner", "Babel-17", "Samuel R. Delany", "Ace Books"],
      [1966, "co_winner", "Flowers for Algernon", "Daniel Keyes", "Harcourt"],
      [1966, "finalist", "The Moon Is a Harsh Mistress", "Robert A. Heinlein", "Putnam Publishing Group"],
      [1965, "winner", "Dune", "Frank Herbert", "Chilton Company"],
      [1965, "finalist", "The Clone", "Theodore L. Thomas; Kate Wilhelm", "Berkley Books"],
    ],
  );
});
