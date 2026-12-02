import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseMilesFranklinRecords } from "./miles-franklin-award";

const prize: PrizeRegistryEntry = {
  id: "miles-franklin-award",
  name: "Miles Franklin Literary Award",
  awardType: "major_award",
  scope: "general",
  bookType: "fiction",
  organization: "Estate of Miles Franklin (administered by Perpetual)",
  geography: "Australia",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "miles-franklin-award",
  name: "Miles Franklin Literary Award",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/Miles_Franklin_Award",
  sourceLabel: "Wikipedia: Miles Franklin Literary Award",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const fixture = `
==Winners, old dating convention==
===1960–1969===
{| class="wikitable sortable" width="75%"
! scope="col" width="10%"|Year
! scope="col" | Author
! scope="col" | Title
! scope="col" | Publisher
!Ref
|-
! rowspan="2" scope="row" | [[1962 in Australian literature|1962]]
| [[Thea Astley]]
| ''[[The Well Dressed Explorer]]''
| [[Angus and Robertson]]
| rowspan="2"|<ref>{{cite web|title="The Miles Franklin Award" |url=http://nla.gov.au/x}}</ref>
|-
|[[George Turner (writer)|George Turner]]
|''[[The Cupboard Under the Stairs]]''
|[[Orion Publishing Group|Cassell]]
|-
! scope="row"| [[1973 in Australian literature|1973]]
|colspan=3|Award withheld after the judges decided that none of the novels entered was good enough
| <ref>{{cite web|title=No Award}}</ref>
|}

==Winners, new dating convention==
===2020–===
{| class="wikitable sortable" width="75%"
! scope="col" width="10%"|Year
! scope="col" | Author
! scope="col" | Title
! scope="col" | Publisher
!Ref
|-
! [[2021 in Australian literature|2021]]
| [[Amanda Lohrey]]
| ''[[The Labyrinth (Lohrey novel)|The Labyrinth]]''
| [[Text Publishing]]
| <ref name=":0">{{Cite web |title=x}}</ref>
|}

== Controversies ==
Text.

==Nominated works==
=== 2020s ===
{| class="wikitable sortable mw-collapsible" width="75%"
|+Miles Franklin Literary Award honorees (2020–present)
!Year
!Author
!Title
!Result
|- style="background:#cddeff"
! rowspan="5" |[[2021 in Australian literature|2021]]<br><small><small>announced in 2021</small></small>
|'''[[Amanda Lohrey]]'''
|'''''{{sortname|last=Labyrinth|first=The|link=The Labyrinth (Lohrey novel)}}'''''
|'''Winner<ref name=":0" />'''
|- style="background:lightyellow"
|{{sortname|last=Adiga|first=Aravind|link=}}
|''Amnesty''
| rowspan="2" |Shortlist<ref>{{Cite web |title=Miles Franklin 2021 shortlist announced}}</ref>
|- style="background:lightyellow"
|{{sortname|last=Wood|first=Daniel Davis|link=}}{{efn|A footnote that must not leak.}}
|''{{sortname|last=the Edge of the Solid World|first=At|link=|nolink=1}}''
|-
|{{sortname|last=Jones|first=Gail|dab=writer}}
|''[[Our Shadows]]''
| rowspan="2" |longlist<ref>{{Cite web|title=longlist}}</ref>
|-
|{{sortname|last=McKay|first=Laura Jean}}
|''{{sortname|last=Animals in That Country|first=The|dab=novel}}''
|}

== Notes ==
`;

test("parseMilesFranklinRecords merges winners tables with nominated works and keeps joint and withheld years honest", () => {
  const records = parseMilesFranklinRecords(prize, category, fixture);
  const summary = records.map((record) => [record.year, record.status, record.title, record.authors.join("; "), record.publisher ?? ""]);
  assert.deepEqual(summary, [
    [2021, "winner", "The Labyrinth", "Amanda Lohrey", "Text Publishing"],
    [2021, "shortlist", "Amnesty", "Aravind Adiga", ""],
    [2021, "shortlist", "At the Edge of the Solid World", "Daniel Davis Wood", ""],
    [2021, "longlist", "Our Shadows", "Gail Jones", ""],
    [2021, "longlist", "The Animals in That Country", "Laura Jean McKay", ""],
    [1962, "co_winner", "The Cupboard Under the Stairs", "George Turner", "Cassell"],
    [1962, "co_winner", "The Well Dressed Explorer", "Thea Astley", "Angus and Robertson"],
  ]);
  assert.ok(records.every((record) => record.bookType === "fiction"));
  assert.ok(records.every((record) => !/[{}[\]<>|]|''|withheld/i.test(`${record.title} ${record.authors.join(" ")}`)));
});

test("parseMilesFranklinRecords fails loudly on an unrecognized result", () => {
  const broken = fixture.replace("| rowspan=\"2\" |longlist", "| rowspan=\"2\" |Highly commended");
  assert.throws(() => parseMilesFranklinRecords(prize, category, broken), /Unrecognized Miles Franklin result/);
});
