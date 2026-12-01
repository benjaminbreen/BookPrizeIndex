import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseBookerPrizeRecords } from "./booker-prize";

const samplePrize: PrizeRegistryEntry = {
  id: "booker-prize",
  name: "Booker Prize",
  awardType: "major_award",
  scope: "general",
  bookType: "fiction",
  organization: "Booker Prize Foundation",
  geography: "United Kingdom / International",
  categories: [],
};

const sampleCategory: PrizeCategoryRegistryEntry = {
  id: "booker-prize-fiction",
  name: "Fiction",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/List_of_winners_and_nominated_authors_of_the_Booker_Prize",
  sourceLabel: "Wikipedia: Booker Prize",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

test("Booker Prize parser extracts winners, co-winners, shortlists, longlists, and publishers", () => {
  const fixture = `
== Winners, shortlists and longlists ==
{|class="sortable wikitable"
!Year
!Award
!Author
!Title
!Publisher
!Judges
|-
!rowspan=3 |[[2019 Booker Prize|2019]]
|rowspan=2 style="background:#FAEB86" |Winners<ref>cite</ref>
|[[Margaret Atwood]]
|''[[The Testaments]]''
|[[Chatto & Windus]]
|rowspan=3 |
*[[Peter Florence]] (chair)
|-
|[[Bernardine Evaristo]]
|''[[Girl, Woman, Other]]''
|[[Hamish Hamilton]]
|-
|Shortlist
|[[Lucy Ellmann]]
|''[[Ducks, Newburyport]]''
|[[Galley Beggar Press]]
|-
!rowspan=2 |[[2023 Booker Prize|2023]]
|Winner
|[[Paul Lynch (writer)|Paul Lynch]]
|''[[Prophet Song]]''
|[[Oneworld Publications]]
|rowspan=2 |
*[[Esi Edugyan]] (chair)
|-
|Longlist<ref>{{cite web |date=28 July 2026 |title=The Booker Prize 2026
|url=https://thebookerprizes.com/2026}}</ref>
|[[Tan Twan Eng]]
|''[[The House of Doors]]''
|[[Canongate Books]]
|}
`;

  const records = parseBookerPrizeRecords(samplePrize, sampleCategory, fixture);
  assert.equal(records.length, 5);
  assert.equal(records.every((r) => r.bookType === "fiction"), true);

  const atwood = records.find((r) => r.title === "The Testaments");
  assert.equal(atwood?.status, "co_winner");
  assert.equal(atwood?.publisher, "Chatto & Windus");

  const evaristo = records.find((r) => r.title === "Girl, Woman, Other");
  assert.equal(evaristo?.status, "co_winner");

  const ellmann = records.find((r) => r.title === "Ducks, Newburyport");
  assert.equal(ellmann?.status, "shortlist");

  const lynch = records.find((r) => r.title === "Prophet Song");
  assert.equal(lynch?.status, "winner");
  assert.equal(lynch?.year, 2023);

  const tan = records.find((r) => r.title === "The House of Doors");
  assert.equal(tan?.status, "longlist");
});
