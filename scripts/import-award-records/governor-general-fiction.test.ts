import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseGovernorGeneral } from "./governor-general";
import { parseGovernorGeneralFictionRecords, splitCommaSeparatedNames } from "./governor-general-fiction";

const prize: PrizeRegistryEntry = {
  id: "governor-generals-literary-awards",
  name: "Governor General's Literary Awards",
  organization: "Canada Council for the Arts",
  geography: "Canada",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "governor-generals-english-fiction",
  name: "English-language Fiction",
  bookType: "fiction",
  officialUrl: "https://ggbooks.ca/past-winners-and-finalists",
  sourceUrl: "https://en.wikipedia.org/wiki/Governor_General%27s_Award_for_English-language_fiction",
  sourceLabel: "Wikipedia: Governor General's Award for English-language fiction",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const fixture = `
===1960s===
{| class="wikitable sortable mw-collapsible" width="100%"
!Year
!width="40%"|Author
!width="50%"|Title
!Ref
|-
| [[1966 Governor General's Awards|1966]]
| style="background:#FAEB86"|'''{{sortname|last=Laurence|first=Margaret}}'''
| style="background:#FAEB86" | '''''{{sortname|last=Jest of God|first=A}}'''''
| <ref>"Authors honored". ''Saskatoon Star-Phoenix'', June 6, 1967.</ref>
|-
| [[1967 Governor General's Awards|1967]]
| colspan="2" | ''No award presented''
| <ref>"Awards honor poets, ignore novelists".</ref>
|-
| rowspan="2"| [[1968 Governor General's Awards|1968]]
| style="background:#FAEB86"| '''{{sortname|last=Munro|first=Alice}}'''
| style="background:#FAEB86"| '''''[[Dance of the Happy Shades]]'''''
| rowspan=2| <ref>"Empty chairs mar ceremony".</ref>
|-
| style="background:#FAEB86"| '''{{sortname|last=Richler|first=Mordecai}}'''
| style="background:#FAEB86"| '''''[[Cocksure]]'''''
|}

===2020s===
{| class="wikitable sortable mw-collapsible" width="100%"
!Year
!width="40%"|Author
!width="50%"|Title
!Ref
|-
| rowspan="3"| [[2024 Governor General's Awards|2024]]
| style="background:#FAEB86" | '''[[Kai Thomas]]'''
| style="background:#FAEB86" | '''''In the Upper Country'''''
| <ref>Winner citation.</ref>
|-
| [[Kent Monkman]], [[Gisèle Gordon]]
| ''The Memoirs of Miss Chief Eagle Testickle: Vol. 1''
| rowspan=2| <ref>Finalist citation.</ref>
|-
|  {{sortname|last=Ekwuyasi|first=Francesca}}
|  ''[[Butter Honey Pig Bread]]''
|}
`;

test("parseGovernorGeneralFictionRecords reads winners, finalists, ties, and no-award years", () => {
  const records = parseGovernorGeneralFictionRecords(prize, category, fixture);
  assert.deepEqual(
    records.map((r) => [r.year, r.status, r.title, r.authors.join("; "), r.bookType]),
    [
      [2024, "winner", "In the Upper Country", "Kai Thomas", "fiction"],
      [2024, "finalist", "Butter Honey Pig Bread", "Francesca Ekwuyasi", "fiction"],
      [2024, "finalist", "The Memoirs of Miss Chief Eagle Testickle: Vol. 1", "Kent Monkman; Gisèle Gordon", "fiction"],
      [1968, "co_winner", "Cocksure", "Mordecai Richler", "fiction"],
      [1968, "co_winner", "Dance of the Happy Shades", "Alice Munro", "fiction"],
      [1966, "winner", "A Jest of God", "Margaret Laurence", "fiction"],
    ],
  );
  for (const record of records) {
    assert.doesNotMatch(`${record.title} ${record.authors.join(" ")}`, /[[\]{}<>|]|ref/);
  }
});

test("the non-fiction parser still selects only its captioned tables", () => {
  assert.throws(() => parseGovernorGeneral(prize, category, fixture), /Could not find/);
});

test("splitCommaSeparatedNames only splits lists of multi-word names", () => {
  assert.deepEqual(splitCommaSeparatedNames("Kent Monkman, Gisèle Gordon"), ["Kent Monkman", "Gisèle Gordon"]);
  assert.deepEqual(splitCommaSeparatedNames("Henry Louis Gates, Jr."), ["Henry Louis Gates, Jr."]);
});
