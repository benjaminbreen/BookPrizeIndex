import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { COSTA_FICTION_SOURCES, parseCostaFictionRecords } from "./costa-fiction";

const prize: PrizeRegistryEntry = {
  id: "costa-book-awards",
  name: "Costa Book Awards",
  organization: "Costa / Booksellers Association",
  geography: "United Kingdom",
  categories: [],
};

const novel: PrizeCategoryRegistryEntry = {
  id: "costa-novel",
  name: "Novel",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/Costa_Book_Award_for_Novel",
  sourceLabel: "Wikipedia: Costa Book Award for Novel",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const firstNovel: PrizeCategoryRegistryEntry = {
  ...novel,
  id: "costa-first-novel",
  name: "First Novel",
  sourceUrl: "https://en.wikipedia.org/wiki/Costa_Book_Award_for_First_Novel",
  sourceLabel: "Wikipedia: Costa Book Award for First Novel",
};

const novelFixture = `
{| class="wikitable sortable"
|+Costa Book Award for Novel winners and finalists<ref>{{Cite web|title=Past Winners}}</ref>
!Year
!Author
!Title
!Result
!Ref.
|-style="background:lightyellow;"
![[1980 Whitbread Awards|1980]]
|{{sortname|David|Lodge|David Lodge (author)}}
|''[[How Far Can You Go?]] {{blue ribbon}}''
|Winner
|
|- style="background:lightyellow;"
! rowspan="5" |[[2004 Whitbread Awards|2004]]
|{{sortname|Andrea|Levy}}
|[[Small Island (novel)|''Small Island'']] ''{{blue ribbon}}''
|Winner
|
|-
|{{sortname|Kate|Atkinson|Kate Atkinson (writer)}}
|''[[Case Histories]]''
| rowspan="4" |Shortlist
|
|-
|{{sortname|Louis|de Bernières|}}
|''[[Birds Without Wings (novel)|Birds Without Wings]]''
|
|-
|{{sortname|Andrea|Levy|}}
|''[[Small Island (novel)|Small Island]]''
|
|-
|- style="background:lightyellow;"
! rowspan="2" |2021
|{{sortname|Claire|Fuller}}
|''[[Unsettled Ground]]''
|Winner
|<ref>{{Cite web|title=Costa Book Awards 2021 category winners announced}}</ref>
|-
|{{Sortname|first=Jessie|last=Greengrass}}
|{{Sort|High House|''[[The High House]]''}}
| rowspan="1" |Shortlist
| rowspan="1" |<ref>{{Cite web |title=Costa prize 2021 shortlists}}</ref>
|}
`;

const firstNovelFixture = `
{| class="wikitable sortable"
!Year
!Author
!Title
!
!Ref.
|- style="background:#cddeff"
![[1974 Whitbread Awards|1974]]
|{{sortname|Claire|Tomalin}}
|''The Life and Death of Mary Wollstonecraft''
|Winner
|
|-
| colspan="3" |''No award presented 1976-1980''
|
|
|- style="background:#cddeff"
![[1981 Whitbread Awards|1981]]
|{{sortname|William|Boyd|William Boyd (writer) }}
|''[[A Good Man in Africa (novel)|A Good Man in Africa]]''
|Winner
|
|- style="background:#cddeff"
! rowspan="2" |[[1991 Whitbread Awards|1997]]
|{{sortname|Pauline|Melville}}
|''[[The Ventriloquist's Tale]]''
|Winner
|
|-
|{{sortname|Anne   |Haverty}}
|''[[One Day as a Tiger]]''
| rowspan="1" |Shortlist
|
|}
`;

test("parseCostaFictionRecords reads winners and carried-forward shortlist rows", () => {
  const records = parseCostaFictionRecords(prize, novel, novelFixture);
  assert.deepEqual(
    records.map((r) => [r.year, r.status, r.title, r.authors.join("; "), r.bookType]),
    [
      [2021, "winner", "Unsettled Ground", "Claire Fuller", "fiction"],
      [2021, "finalist", "The High House", "Jessie Greengrass", "fiction"],
      // The 2004 winner is repeated in the shortlist rows; it stays a single winner record.
      [2004, "winner", "Small Island", "Andrea Levy", "fiction"],
      [2004, "finalist", "Birds Without Wings", "Louis de Bernières", "fiction"],
      [2004, "finalist", "Case Histories", "Kate Atkinson", "fiction"],
      [1980, "winner", "How Far Can You Go?", "David Lodge", "fiction"],
    ],
  );
});

test("parseCostaFictionRecords drops First Novel rows before the configured first fiction year", () => {
  const source = COSTA_FICTION_SOURCES.find((entry) => entry.categoryId === "costa-first-novel");
  assert.equal(source?.firstFictionYear, 1981);
  const records = parseCostaFictionRecords(prize, firstNovel, firstNovelFixture, source);
  assert.deepEqual(
    records.map((r) => [r.year, r.status, r.title, r.authors.join("; ")]),
    [
      [1997, "winner", "The Ventriloquist's Tale", "Pauline Melville"],
      [1997, "finalist", "One Day as a Tiger", "Anne Haverty"],
      [1981, "winner", "A Good Man in Africa", "William Boyd"],
    ],
  );
});
