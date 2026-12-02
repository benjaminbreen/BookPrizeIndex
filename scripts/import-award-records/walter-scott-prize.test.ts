import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseWalterScottPrizeRecords } from "./walter-scott-prize";

const prize: PrizeRegistryEntry = {
  id: "walter-scott-prize",
  name: "Walter Scott Prize for Historical Fiction",
  awardType: "award",
  scope: "subject",
  bookType: "fiction",
  organization: "Walter Scott Prize (founded by the Duke and Duchess of Buccleuch)",
  geography: "United Kingdom / Commonwealth",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "walter-scott-prize",
  name: "Walter Scott Prize for Historical Fiction",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/Walter_Scott_Prize",
  sourceLabel: "Wikipedia: Walter Scott Prize for Historical Fiction",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const fixture = `
Intro.{{refn|group=lower-alpha| Scott subtitled his first historical novel.}}

==Recipients==
{| class="wikitable sortable mw-collapsible"
! scope=col |Year
! scope=col |Author
! scope=col |Title
! scope=col |Story and setting
! scope=col |Result
! scope=col |{{Ref heading}}
|- style="background:lightyellow;" color:black
! rowspan="3" |2013
|data-sort-value="Tan, Twan Eng"|'''[[Tan Twan Eng]]'''
|'''''[[The Garden of Evening Mists]]'''''
|'''1940s and '50s Malaya'''
|'''Winner'''
|<ref>{{Cite web |title=Awards: Walter Scott Prize}}</ref>
|-
|{{sortname|Hilary|Mantel}}
|''[[Bring Up the Bodies]]''
|1532–1536 England following Thomas Cromwell
| rowspan="2" |Shortlist
| rowspan="2" |<ref>{{cite web |title=Shortlist}}</ref>
|-
|{{Sortname|Andrew|Miller|Andrew Miller (novelist)}}
|''[[Pure (Miller novel)|Pure]]''
|1786 Paris, France
|-
|- style="background:lightyellow;" color:black
! rowspan="2" |2026
|{{Sortname|Alice|Jolly}}
|'''''The Matchbox Girl'''''
|'''1930s or '40s Austria'''
|''Winner''
|<ref>{{cite web|title=Alice Jolly wins}}</ref>
|-
|{{Sortname|Graeme Macrae|Burnet}}
|''Benbecula''
|1857 Benbecula
| rowspan="1" |Shortlist
| rowspan="1" |<ref>{{Cite web |title=2026 shortlist}}</ref>
|}

==Notes==
`;

test("parseWalterScottPrizeRecords reads winners and rowspanned shortlists without leaking markup", () => {
  const records = parseWalterScottPrizeRecords(prize, category, fixture);
  assert.deepEqual(
    records.map((record) => [record.year, record.status, record.title, record.authors.join("; ")]),
    [
      [2026, "winner", "The Matchbox Girl", "Alice Jolly"],
      [2026, "shortlist", "Benbecula", "Graeme Macrae Burnet"],
      [2013, "winner", "The Garden of Evening Mists", "Tan Twan Eng"],
      [2013, "shortlist", "Bring Up the Bodies", "Hilary Mantel"],
      [2013, "shortlist", "Pure", "Andrew Miller"],
    ],
  );
  assert.ok(records.every((record) => record.bookType === "fiction" && !record.originalLanguage));
});

test("parseWalterScottPrizeRecords refuses a year whose first row has no result", () => {
  const broken = fixture.replace("|''Winner''", "|");
  assert.throws(() => parseWalterScottPrizeRecords(prize, category, broken), /has no result/);
});
