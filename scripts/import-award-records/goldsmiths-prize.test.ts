import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseGoldsmithsPrizeRecords } from "./goldsmiths-prize";

const prize: PrizeRegistryEntry = {
  id: "goldsmiths-prize",
  name: "Goldsmiths Prize",
  awardType: "award",
  scope: "general",
  bookType: "fiction",
  organization: "Goldsmiths, University of London",
  geography: "United Kingdom / Ireland",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "goldsmiths-prize",
  name: "Goldsmiths Prize",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/Goldsmiths_Prize",
  sourceLabel: "Wikipedia: Goldsmiths Prize",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const fixture = `
==Winners and shortlists==
{| class="wikitable"
|+Key
|style="background:lightyellow|({{Blue ribbon}}) winner
|-
|shortlisted
|}
{| class="wikitable sortable"
|+Shortlisted and winning books
!Year
!Author
!Novel
!Publisher
!Notes
|-
! rowspan="3" |2022
|style="background:lightyellow"|{{blue ribbon}} [[Natasha Soobramanien]] and [[Luke Williams (Scottish author)|Luke Williams]]
|style="background:lightyellow"|''[[Diego Garcia (novel)|Diego Garcia]]''
|style="background:lightyellow"|[[Fitzcarraldo Editions]]
| rowspan="3" |<small>The shortlist was announced on 5 October, and the winner on 10 November.</small><ref>{{Cite web |last=Ellis |first=Lizzie |title=Collaborative novel wins the Goldsmiths Prize 2022 |url=https://www.gold.ac.uk/news/goldsmiths-prize-2022-winner/}}</ref>
|-
|[[Mona Arshi]]
|''Somebody Loves You''
|[[And Other Stories]]
|-
|[[Yara Rodrigues Fowler]]
|''there are more things''
|Fleet
|-
! rowspan="3" |2013
|style="background:lightyellow"|{{blue ribbon}} [[Eimear McBride]]
|style="background:lightyellow"|''[[A Girl Is a Half-formed Thing]]''
|style="background:lightyellow"|[[Galley Beggar Press]]
| rowspan="3" |<small>The shortlist was announced on 1 October,<ref>{{cite web|date=1 October 2013|title=Shortlist 2013}}</ref> and the winner on 13 November.</small>
|-
|[[Philip Terry (author)|Philip Terry]]
|''tapestry''<!--lower case by author design-->
|Reality Street
|-
|[[Ali Smith]]
|''[[Artful (novel)|Artful]]''
|[[Penguin Books]]
|-
|}

==References==
{{Reflist|30em}}
`;

test("parseGoldsmithsPrizeRecords marks the blue-ribbon row as winner and the rest as shortlist", () => {
  const records = parseGoldsmithsPrizeRecords(prize, category, fixture);
  assert.deepEqual(
    records.map((record) => [record.year, record.status, record.title, record.authors.join("; "), record.publisher]),
    [
      [2022, "winner", "Diego Garcia", "Natasha Soobramanien; Luke Williams", "Fitzcarraldo Editions"],
      [2022, "shortlist", "Somebody Loves You", "Mona Arshi", "And Other Stories"],
      [2022, "shortlist", "there are more things", "Yara Rodrigues Fowler", "Fleet"],
      [2013, "winner", "A Girl Is a Half-formed Thing", "Eimear McBride", "Galley Beggar Press"],
      [2013, "shortlist", "Artful", "Ali Smith", "Penguin Books"],
      [2013, "shortlist", "tapestry", "Philip Terry", "Reality Street"],
    ],
  );
  assert.ok(records.every((record) => record.bookType === "fiction"));
  for (const record of records) {
    assert.doesNotMatch(`${record.title} ${record.authors.join(" ")} ${record.publisher}`, /[{}[\]'<>|]|ribbon|ref|small/i);
  }
});

test("parseGoldsmithsPrizeRecords refuses a year with no marked winner", () => {
  const broken = fixture.replace("|style=\"background:lightyellow\"|{{blue ribbon}} [[Eimear McBride]]", "|[[Eimear McBride]]");
  assert.throws(() => parseGoldsmithsPrizeRecords(prize, category, broken), /2013 has 0 winners/);
});
