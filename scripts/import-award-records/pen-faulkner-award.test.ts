import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parsePenFaulknerFictionRecords } from "./pen-faulkner-award";

const prize: PrizeRegistryEntry = {
  id: "pen-faulkner-award",
  name: "PEN/Faulkner Award for Fiction",
  awardType: "major_award",
  scope: "general",
  bookType: "fiction",
  organization: "PEN/Faulkner Foundation",
  geography: "United States",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "pen-faulkner-fiction",
  name: "Fiction",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/PEN/Faulkner_Award_for_Fiction",
  sourceLabel: "Wikipedia: PEN/Faulkner Award for Fiction",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const fixture = `
==PEN/Faulkner Award for Fiction==
=== 1990s ===
{| class="wikitable sortable mw-collapsible" style="width:100%"
|+PEN/Faulkner Award for Fiction winners, 1990–1999<ref name=":0" />
! scope="col" width="5%" | Year
! scope="col" width="30%" | Author
! scope="col" width="50%" | Title
! scope="col" width="10%" | Result
! scope="col" width="5%" | {{ref heading}}
|-style="background:#cddeff"
! rowspan="3" |1990
|{{sortname|E. L.|Doctorow|last=|first=}}
|''[[Billy Bathgate]]''
|Winner
|
|-
|{{sortname|last=Gloss|first=Molly}}
|''{{sortname|2=Jump-Off Creek|1=The|nolink=1}}''
|Shortlist
|<ref>{{Cite web |title=a |url=https://example.org}}</ref>
|-
|{{sortname|last=Watanabe|first=Sylvia}}
|''Talking to the Dead''
|
|
|}

=== 2020s ===
{| class="wikitable sortable mw-collapsible" style="width:100%"
! scope="col" | Year
! scope="col" | Author
! scope="col" | Title
! scope="col" | Result
! scope="col" | {{ref heading}}
|-style="background:#cddeff"
! rowspan="2" |2024
|{{sortname|last=Jiménez|first=Claire}}
|''{{sortname|2=What Happened to Ruthy Ramirez|1=|nolink=1}}''
|Winner
|<ref name=":14">{{Cite web |title=Announcing the Winner |url=https://example.org}}</ref>
|-
|{{sortname|last=Brinkley |first=Jamel }}
|''Witness''
|Shortlist
| rowspan="1" | <ref name=":12"/>
|}

==References==
{{reflist}}
`;

test("PEN/Faulkner parser reads decade tables, blank shortlist results, and sortname variants", () => {
  const records = parsePenFaulknerFictionRecords(prize, category, fixture);
  assert.deepEqual(
    records.map((record) => [record.year, record.status, record.title, record.authors.join("; ")]),
    [
      [2024, "winner", "What Happened to Ruthy Ramirez", "Claire Jiménez"],
      [2024, "shortlist", "Witness", "Jamel Brinkley"],
      [1990, "winner", "Billy Bathgate", "E. L. Doctorow"],
      [1990, "shortlist", "Talking to the Dead", "Sylvia Watanabe"],
      [1990, "shortlist", "The Jump-Off Creek", "Molly Gloss"],
    ],
  );
  assert.ok(records.every((record) => record.bookType === "fiction" && record.sourceUrl === category.sourceUrl));
  assert.ok(records.every((record) => !/[{}[\]<>|]/.test(`${record.title} ${record.authors.join(" ")}`)));
});
