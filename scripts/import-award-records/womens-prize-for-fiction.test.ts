import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseWomensPrizeRecords } from "./womens-prize-for-fiction";

const prize: PrizeRegistryEntry = {
  id: "womens-prize-for-fiction",
  name: "Women's Prize for Fiction",
  awardType: "major_award",
  scope: "general",
  bookType: "fiction",
  organization: "Women's Prize Trust",
  geography: "United Kingdom / International",
  officialUrl: "https://womensprize.com/the-womens-prize-for-fiction/",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "womens-prize-for-fiction",
  name: "Women's Prize for Fiction",
  bookType: "fiction",
  awardType: "major_award",
  officialUrl: "https://womensprize.com/the-womens-prize-for-fiction/",
  sourceUrl: "https://en.wikipedia.org/wiki/List_of_Women%27s_Prize_for_Fiction_winners",
  sourceLabel: "Wikipedia: List of Women's Prize for Fiction winners",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

test("parseWomensPrizeRecords parses decade tables, named sortname params, and Efn notes", () => {
  const fixture = `
=== 1990s ===
{| class="wikitable sortable"
!scope=col |Year
!scope=col |Author
!scope=col |Title
!scope=col |Result
!scope=col |{{Refh}}
|-style=background:#cddeff
! scope=rowgroup rowspan="2" |[[1996 in literature|1996]]
|{{sortname|last=Dunmore|first=Helen}}{{Efn|Inaugural winner}}
|''{{sortname|1=A|2=Spell of Winter}}''
|Winner
|<ref>{{cite news
|url=https://example.com
|title=Test}}</ref>
|-
|{{sortname|last=Tan|first=Amy}}
|''{{sortname|1=The|2=Hundred Secret Senses}}''
|Shortlist
|
|}

=== 2020s ===
{| class="wikitable sortable"
!scope=col |Year
!scope=col |Author
!scope=col |Title
!scope=col |Result
!scope=col |{{Refh}}
|-style=background:#cddeff
! rowspan="2" |[[2025 in literature|2025]]
|{{sortname|Yael|van der Wouden}}
|''[[The Safekeep]]''
|Winner
|<ref name="test" />
|-
|{{sortname|Miranda|July}}
|''[[All Fours (novel)|All Fours]]''
|Shortlist
|<ref name="test" />
|}
`;

  const records = parseWomensPrizeRecords(prize, category, fixture);
  assert.equal(records.length, 4);
  assert.deepEqual(
    records.map((r) => ({ year: r.year, status: r.status, title: r.title, authors: r.authors, bookType: r.bookType })),
    [
      { year: 2025, status: "winner", title: "The Safekeep", authors: ["Yael van der Wouden"], bookType: "fiction" },
      { year: 2025, status: "shortlist", title: "All Fours", authors: ["Miranda July"], bookType: "fiction" },
      { year: 1996, status: "winner", title: "A Spell of Winter", authors: ["Helen Dunmore"], bookType: "fiction" },
      { year: 1996, status: "shortlist", title: "The Hundred Secret Senses", authors: ["Amy Tan"], bookType: "fiction" },
    ],
  );
});
