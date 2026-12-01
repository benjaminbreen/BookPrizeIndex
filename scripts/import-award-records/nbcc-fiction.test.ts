import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseNbccFictionRecords } from "./nbcc-fiction";

const prize: PrizeRegistryEntry = {
  id: "national-book-critics-circle-awards",
  name: "National Book Critics Circle Awards",
  awardType: "major_award",
  scope: "general",
  organization: "National Book Critics Circle",
  geography: "United States",
  officialUrl: "https://www.bookcritics.org/awards/",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "nbcc-fiction",
  name: "Fiction",
  bookType: "fiction",
  awardType: "major_award",
  officialUrl: "https://www.bookcritics.org/awards/",
  sourceUrl: "https://en.wikipedia.org/wiki/National_Book_Critics_Circle_Award_for_Fiction",
  sourceLabel: "Wikipedia: National Book Critics Circle Award for Fiction",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

test("parseNbccFictionRecords parses winners, finalists, and strips translator credits from author cells", () => {
  const fixture = `
{| class="wikitable sortable"
|-
! scope="col" |Year
! scope="col" |Author
! scope="col" |Title
! scope="col" |Result
! scope="col" |{{Ref heading}}
|- style="background:#cddeff"
! rowspan="2" |2025
| {{Sortname|Han|Kang}} with e. yaewon and Paige Aniyah Morris (trans.)
| ''[[We Do Not Part]]''
| Winner
| <ref>{{Cite news
|url=https://example.com
|title=Test}}</ref>
|-
| {{Sortname|Karen|Russell}}
| ''{{Sort|Antidote, The|The Antidote}}''
| rowspan="1" |Finalist
| <ref name="test" />
|}
`;

  const records = parseNbccFictionRecords(prize, category, fixture);
  assert.equal(records.length, 2);
  assert.deepEqual(
    records.map((r) => ({ year: r.year, status: r.status, title: r.title, authors: r.authors, bookType: r.bookType })),
    [
      { year: 2025, status: "winner", title: "We Do Not Part", authors: ["Han Kang"], bookType: "fiction" },
      { year: 2025, status: "finalist", title: "The Antidote", authors: ["Karen Russell"], bookType: "fiction" },
    ],
  );
});
