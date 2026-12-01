import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseNationalBookAwards } from "./national-book-awards";

const samplePrize: PrizeRegistryEntry = {
  id: "national-book-awards",
  name: "National Book Awards",
  awardType: "major_award",
  scope: "general",
  organization: "National Book Foundation",
  geography: "United States",
  allowDynamicCategories: true,
  categories: [],
};

const sampleCategory: PrizeCategoryRegistryEntry = {
  id: "national-book-awards-fiction",
  name: "Fiction",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/National_Book_Award_for_Fiction",
  sourceLabel: "Wikipedia: National Book Award for Fiction",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

test("National Book Awards parser handles fiction tables and 1980-1983 format subcategories with bookType=fiction", () => {
  const fixture = `
==== 1980-1983 ====
{| class="wikitable sortable mw-collapsible"
|+National Book Award for Fiction winners and finalists, 1980-1983
! scope="col" | Year
! scope="col" | Category
! scope="col" | Author
! scope="col" | Title
! scope="col" | Result
|- style=background:LemonChiffon; color:black
! rowspan="2" |1980
! rowspan="2" |Hardcover
|{{sortname|last=Styron|first=William}}
|''[[Sophie's Choice (novel)|Sophie's Choice]]''
|Winner
|-
|{{sortname|last=Baldwin|first=James}}
|''[[Just Above My Head]]''
|Finalist
|}

=== 2020s ===
{| class="wikitable sortable mw-collapsible"
|+National Book Award for Fiction winners and finalists, 2020–present
! scope="col" | Year
! scope="col" | Author
! scope="col" | Title
! scope="col" | Result
|- style=background:LemonChiffon; color:black
! rowspan="2" |2020
|{{sortname|last=Yu|first=Charles}}
|''[[Interior Chinatown]]''
|Winner
|-
|{{sortname|last=Zhang|first=C Pam}}
|''[[How Much of These Hills Is Gold]]''
|Finalist
|}
`;

  const records = parseNationalBookAwards(samplePrize, sampleCategory, fixture);
  assert.equal(records.length, 4);
  assert.equal(records.every((r) => r.bookType === "fiction"), true);

  const sophie = records.find((r) => r.title === "Sophie's Choice");
  assert.equal(sophie?.status, "winner");
  assert.equal(sophie?.categoryName, "Fiction Hardcover");
  assert.equal(sophie?.categoryId, "national-book-awards-fiction-hardcover");

  const yu = records.find((r) => r.title === "Interior Chinatown");
  assert.equal(yu?.status, "winner");
  assert.equal(yu?.categoryName, "Fiction");
  assert.equal(yu?.categoryId, "national-book-awards-fiction");
});
