import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseIrishNovelOfTheYearRecords } from "./irish-book-awards-fiction";

const prize: PrizeRegistryEntry = {
  id: "irish-book-awards",
  name: "An Post Irish Book Awards",
  awardType: "award",
  scope: "general",
  organization: "An Post / Irish Book Awards",
  geography: "Ireland",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "irish-novel",
  name: "Novel of the Year",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/Irish_Book_Awards",
  sourceLabel: "Wikipedia: An Post Irish Book Awards",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const fixture = `
==Winners by year==
Book of the Year winners are indicated with a blue ribbon ({{Blue ribbon}}).

===2003–2005 (Hughes & Hughes Award / Irish Novel)===
* 2003: ''That They May Face the Rising Sun'' by [[John McGahern]]

===2014===
{| class="wikitable"
!Award
!Winner
|-
|Novel of the Year
|''Academy St'' by [[Mary Costello (writer)|Mary Costello]] ({{Blue ribbon}})
|-
|Crime Fiction Book of the Year
|''The Final Silence'' by [[Stuart Neville]]
|-
|Non-Fiction Book of the Year
|''Some Nonfiction'' by Someone
|}

===2025===
{| class="wikitable"
!Award
!Winner
|-
|[[Easons]] Novel of the Year
|''Nesting'' by Roisín O'Donnell<ref>{{Cite web |title=Winners 2025}}</ref>
|-
|Popular Fiction Book of the Year
|''Something Popular'' by An Author
|}

==References==
`;

test("parseIrishNovelOfTheYearRecords takes only the novel category and skips the Hughes & Hughes predecessor", () => {
  const records = parseIrishNovelOfTheYearRecords(prize, category, fixture);
  assert.deepEqual(
    records.map((record) => [record.year, record.status, record.categoryId, record.title, record.authors.join("; ")]),
    [
      [2025, "winner", "irish-novel", "Nesting", "Roisín O'Donnell"],
      [2014, "winner", "irish-novel", "Academy St", "Mary Costello"],
    ],
  );
  assert.ok(records.every((record) => record.bookType === "fiction"));
});
