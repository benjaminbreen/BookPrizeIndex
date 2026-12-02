import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseAnisfieldWolf } from "./anisfield-wolf";
import { parseAnisfieldWolfFictionRecords } from "./anisfield-wolf-fiction";

const nonfiction: PrizeCategoryRegistryEntry = {
  id: "anisfield-wolf-nonfiction",
  name: "Nonfiction",
  sourceUrl: "https://www.anisfield-wolf.org/winners/",
  sourceLabel: "Anisfield-Wolf official winners archive",
  sourceConfidence: "official",
  importStrategy: "official-html",
};

const fiction: PrizeCategoryRegistryEntry = {
  id: "anisfield-wolf-fiction",
  name: "Fiction",
  bookType: "fiction",
  officialUrl: "https://www.anisfield-wolf.org/winners/",
  sourceUrl: "https://en.wikipedia.org/wiki/Anisfield-Wolf_Book_Award",
  sourceLabel: "Wikipedia: Anisfield-Wolf Book Award",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const prize: PrizeRegistryEntry = {
  id: "anisfield-wolf-book-awards",
  name: "Anisfield-Wolf Book Awards",
  organization: "Cleveland Foundation",
  geography: "United States / International",
  categories: [nonfiction, fiction],
};

const fixture = `
== Winners==
=== Fiction ===
{| class="wikitable sortable mw-collapsible"  width="100%"
|+Fiction winners<ref name=":0" />
! scope="col" |Year
! scope="col" |Author
! scope="col" |Title
! scope="col" |{{Ref heading}}
|-
!1945
|{{sortname|Gwethalyn|Graham}}
|''[[Earth and High Heaven]]''
|
|-
! rowspan="2" |2023
|{{Sortname|Lan Samantha|Chang}}
|{{Sort|Trees|''The Family Chao''}}
| rowspan="2" |<ref name=":15">{{Cite web |date=2023-04-05 |title=Awards}}</ref>
|-
|{{Sortname|Geraldine|Brooks|Geraldine Brooks (writer)}}
|''[[Horse (novel)|Horse]]''
|}

=== Poetry ===
{| class="wikitable sortable mw-collapsible"  width="100%"
! scope="col" |Year
! scope="col" |Author
! scope="col" |Title
|-
!2013
|{{sortname|Eugene|Gloria}}
|''My Favorite Warlord''
|}
`;

test("parseAnisfieldWolfFictionRecords reads only the Fiction table and marks shared years", () => {
  const records = parseAnisfieldWolfFictionRecords(prize, fiction, fixture);
  assert.deepEqual(
    records.map((r) => [r.year, r.status, r.title, r.authors.join("; "), r.bookType, r.categoryId]),
    [
      [2023, "co_winner", "Horse", "Geraldine Brooks", "fiction", "anisfield-wolf-fiction"],
      [2023, "co_winner", "The Family Chao", "Lan Samantha Chang", "fiction", "anisfield-wolf-fiction"],
      [1945, "winner", "Earth and High Heaven", "Gwethalyn Graham", "fiction", "anisfield-wolf-fiction"],
    ],
  );
});

test("the official-archive parser does not route Fiction labels into the Wikipedia-sourced fiction category", () => {
  const item = (year: string, label: string, title: string, author: string) => `
<li class="winner-list-item">
  <span class="winner-list-item__award-year">${year}</span>
  <span class="winner-list-item__award-category">${label}</span>
  <p class="winner-list-item__title">${title}</p>
  <p class="winner-list-item__author">${author}</p>
</li>`;
  const html = item("2024", "Fiction", "Tremor", "Teju Cole") + item("2024", "Nonfiction", "Some History", "A. Historian");
  const records = parseAnisfieldWolf(prize, html);
  assert.deepEqual(records.map((r) => [r.categoryId, r.title]), [["anisfield-wolf-nonfiction", "Some History"]]);
});
