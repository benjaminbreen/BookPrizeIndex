import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { nonfictionCategories } from "./national-jewish-book-awards";
import { fictionCategories, parseNjbaFictionRecords } from "./national-jewish-book-awards-fiction";

const pageUrl = "https://en.wikipedia.org/wiki/List_of_winners_of_the_National_Jewish_Book_Award";
const base = {
  sourceLabel: "Wikipedia: List of winners of the National Jewish Book Award",
  sourceConfidence: "secondary" as const,
  importStrategy: "mediawiki-wikitable",
};
const fiction: PrizeCategoryRegistryEntry = { ...base, id: "njba-fiction", name: "Fiction", bookType: "fiction", sourceUrl: `${pageUrl}#Fiction` };
const hebrew: PrizeCategoryRegistryEntry = {
  ...base,
  id: "njba-hebrew-fiction-in-translation",
  name: "Hebrew Fiction in Translation",
  bookType: "fiction",
  sourceUrl: `${pageUrl}#Hebrew_Fiction_in_Translation`,
};
const history: PrizeCategoryRegistryEntry = { ...base, id: "njba-history", name: "History", sourceUrl: `${pageUrl}#History` };

const prize: PrizeRegistryEntry = {
  id: "national-jewish-book-awards",
  name: "National Jewish Book Awards",
  organization: "Jewish Book Council",
  geography: "North America",
  categories: [history, fiction, hebrew],
};

const fixture = `
== Fiction ==
The JJ Greenberg Memorial Award.
{| class="wikitable sortable" style="width:100%"
|+Fiction award winners<ref name="JBC-Fiction" />
! scope="col" style="width:10%"| Year
! scope="col" style="width:40%"| Title
! scope="col" style="width:40%"| Author
! scope="col" style="width:10%"| {{Ref heading}}
|-
|1950
|''{{Sort|Wall|The Wall}}''
|{{Sortname|John|Hersey}}
|<ref>{{Cite magazine |title=John Hersey and the Art of Fact}}</ref>
|-
|2002-2003
|''{{Sort|Russian Debutante's Handbook|The Russian Debutante's Handbook}}''
|{{Sortname|Gary|Shteyngart}}
|
|-
|2014
|''{{Sort|Betrayers|The Betrayers}}''
|{{Sortname|David|Bezmozgis}}
|
|-
|2014
|''[[To Rise Again at a Decent Hour]]''
|{{Sortname|Joshua|Ferris}}
|
|}
== Hebrew Fiction in Translation ==
{| class="wikitable sortable" style="width:100%"
|+Hebrew Fiction in Translation award winners
! scope="col" style="width:10%"| Year
! scope="col" style="width:40%"| Title
! scope="col" style="width:40%"| Author
!Translator
! scope="col" style="width:10%"| {{Ref heading}}
|-
|2022
|''Love''
|{{Sortname|Maayan|Eitan|nolink=1}}
|{{Sortname|Maayan|Eitan|nolink=1}}
|
|-
|2024
|''{{Sort|Hebrew Teacher|The Hebrew Teacher}}''
|{{Sortname|Maya|Arad}}
|{{Sortname|Jessica|Cohen}}
|
|}
== History ==
`;

test("fiction and nonfiction NJBA importers split the registry by bookType", () => {
  assert.deepEqual(fictionCategories(prize).map((c) => c.id), ["njba-fiction", "njba-hebrew-fiction-in-translation"]);
  assert.deepEqual(nonfictionCategories(prize).map((c) => c.id), ["njba-history"]);
});

test("parseNjbaFictionRecords reads winners, combined years, and co-winners", () => {
  const records = parseNjbaFictionRecords(prize, fiction, fixture);
  assert.deepEqual(
    records.map((r) => [r.year, r.status, r.title, r.authors.join("; "), r.bookType]),
    [
      [1950, "winner", "The Wall", "John Hersey", "fiction"],
      [2003, "winner", "The Russian Debutante's Handbook", "Gary Shteyngart", "fiction"],
      [2014, "co_winner", "The Betrayers", "David Bezmozgis", "fiction"],
      [2014, "co_winner", "To Rise Again at a Decent Hour", "Joshua Ferris", "fiction"],
    ],
  );
  assert.match(records[1].notes ?? "", /combined award year "2002-2003"/);
});

test("parseNjbaFictionRecords records translators and the original language for Hebrew fiction", () => {
  const records = parseNjbaFictionRecords(prize, hebrew, fixture);
  assert.deepEqual(
    records.map((r) => [r.year, r.title, r.authors.join("; "), r.translators ?? [], r.originalLanguage]),
    [
      [2022, "Love", "Maayan Eitan", [], "he"],
      [2024, "The Hebrew Teacher", "Maya Arad", ["Jessica Cohen"], "he"],
    ],
  );
  assert.match(records[0].notes ?? "", /repeats the author's name/);
  assert.deepEqual(records[1].englishEdition, { status: "confirmed", title: "The Hebrew Teacher" });
});
