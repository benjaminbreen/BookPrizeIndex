import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import type { BookFormLookup, WikiArticle } from "./wiki-book-form";
import { extractFeminaVieHeureuseRows } from "./femina-vie-heureuse-prize";
import { extractGuardianFictionRows } from "./guardian-fiction-prize";
import { extractHawthorndenRows } from "./hawthornden-prize";
import { extractRhysRows } from "./john-llewellyn-rhys-prize";
import {
  type PrizeRow,
  bookMatchKey,
  buildFixedFormRecords,
  buildMixedFormRecords,
  classifyRowForm,
} from "./mixed-form-records";
import { extractWhSmithRows } from "./wh-smith-literary-award";

const category: PrizeCategoryRegistryEntry = {
  id: "test-prize",
  name: "Test Prize",
  sourceUrl: "https://en.wikipedia.org/wiki/Test_Prize",
  sourceLabel: "Wikipedia: Test Prize",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};
const prize: PrizeRegistryEntry = {
  id: "test-prize",
  name: "Test Prize",
  organization: "Test",
  geography: "United Kingdom",
  categories: [category],
};

const row = (overrides: Partial<PrizeRow>): PrizeRow => ({
  year: 1960,
  title: "A Book",
  authors: ["Some Author"],
  status: "winner",
  rawTitle: "''A Book''",
  ...overrides,
});

test("Hawthornden: reads sortname authors and titles, and link targets", () => {
  const wikitext = `==Awards==
{| class="wikitable sortable"
!Year
!Author
!Title
!Ref.
|-
|[[1923 in literature|1923]]
|{{sortname|last=Garnett|first=David}}
| ''[[Lady into Fox]]''
|
|-
|[[1926 in literature|1926]]
|{{sortname|last=Sackville-West|first=Vita}}
| ''{{sortname|1=The|2=Land|link=The Land (poem)}}''
|<ref name="x" />
|}`;
  const rows = extractHawthorndenRows(wikitext);
  assert.deepEqual(rows.map((r) => [r.year, r.authors, r.title, r.titleTarget]), [
    [1923, ["David Garnett"], "Lady into Fox", "Lady into Fox"],
    [1926, ["Vita Sackville-West"], "The Land", "The Land (poem)"],
  ]);
  assert.equal(classifyRowForm(rows[1].rawTitle, rows[1].title).form, "poetry");
});

test("Femina–Vie Heureuse: reads only the Vie Heureuse table (Year, Title, Author)", () => {
  const wikitext = `===Prix Femina===
{| class="wikitable"
!Year!!Title!!Author
|-
|1904|| ''La Conquête de Jérusalem'' || Myriam Harry
|}
===Femina–Vie Heureuse===
{| class=" wikitable sortable"
!Year
!Title
!Author
|-
|1925|| ''[[A Passage to India]]'' || [[E. M. Forster]]
|}`;
  const rows = extractFeminaVieHeureuseRows(wikitext);
  assert.deepEqual(rows.map((r) => [r.year, r.title, r.authors]), [[1925, "A Passage to India", ["E. M. Forster"]]]);
});

test("W. H. Smith: header-cell years, and the children's table is skipped", () => {
  const wikitext = `==Winners==
{| class="wikitable sortable"
! Year !! Author !! Title
|-
!1959
| [[Patrick White]] || ''[[Voss (novel)|Voss]]''
|}
==WH Smith Mind-Boggling Book Award==
{| class="wikitable"
! Year !! Author !! Title
|-
!1993
| Someone || ''A Children's Book''
|}`;
  const rows = extractWhSmithRows(wikitext);
  assert.deepEqual(rows.map((r) => [r.year, r.title, r.titleTarget]), [[1959, "Voss", "Voss (novel)"]]);
  assert.equal(classifyRowForm(rows[0].rawTitle, rows[0].title).form, "fiction");
});

test("Rhys: no-award years, result column, split years, and duplicate listings", () => {
  const wikitext = `==Winners (1942–1999)==
{| class="wikitable"
! Year
!Author
! Title
! ISBN
!Ref.
|-
!1952
| No award || No award ||
|
|-
!1962
| {{sortname|last=Lucie-Smith|first=Edward}}|| ''A Tropical Childhood and Other Poems'' ||
|
|}
==Winners and shortlists (since 2000)==
{| class="wikitable"
!Year
!Author
!Title
!Result
!Ref.
|- style=background:#cddeff
! rowspan="3" |2002
|Mary Laven
|''Virgins of Venice''
|Winner
|
|-
|Kamila Shamsie
|''Kartography''
|Finalist
|
|-
|Mary Laven
|''Virgins of Venice''
|Finalist
|
|- style=background:#cddeff
! rowspan="1" |2006/7
|Sarah Hall
|''The Carhullan Army''
|Winner
|
|}`;
  const rows = extractRhysRows(wikitext);
  assert.deepEqual(rows.map((r) => [r.year, r.status, r.title]), [
    [1962, "winner", "A Tropical Childhood and Other Poems"],
    [2002, "winner", "Virgins of Venice"],
    [2002, "shortlist", "Kartography"],
    [2006, "winner", "The Carhullan Army"],
  ]);
  assert.match(rows[3].note ?? "", /2006\/7/);
});

test("Guardian Fiction: bulleted list with a tie", () => {
  const wikitext = `==Winners==

*1978: [[Roy Heath]], ''[[The Murderer (Roy Heath novel)|The Murderer]]''
*1979: [[Neil Jordan]], ''[[Night in Tunisia (short story collection)|Night in Tunisia]]'' and [[Dambudzo Marechera]], ''[[The House of Hunger]]''

==References==`;
  const rows = extractGuardianFictionRows(wikitext);
  assert.deepEqual(rows.map((r) => [r.year, r.authors[0], r.title]), [
    [1978, "Roy Heath", "The Murderer"],
    [1979, "Neil Jordan", "Night in Tunisia"],
    [1979, "Dambudzo Marechera", "The House of Hunger"],
  ]);
  const records = buildFixedFormRecords(prize, category, rows, "fiction");
  assert.ok(records.every((record) => record.bookType === "fiction" && record.sourceUrl === category.sourceUrl));
});

test("mixed form: row, title article, author article, other prize, then left out", () => {
  const titleForms = new Map<string, BookFormLookup>([
    ["Tarka the Otter", { usable: true, form: "fiction", url: "https://en.wikipedia.org/wiki/Tarka_the_Otter" }],
    ["Conflict Book", { usable: true, form: "nonfiction", url: "https://en.wikipedia.org/wiki/Conflict_Book" }],
  ]);
  const authorArticles = new Map<string, WikiArticle>([
    ["Author Page", {
      target: "Author Page",
      title: "Author Page",
      url: "https://en.wikipedia.org/wiki/Author_Page",
      missing: false,
      redirectedAway: false,
      wikitext: "She wrote the memoir ''Quiet Years'' in 1960.",
    }],
  ]);
  const singleFormIndex = new Map([
    [bookMatchKey("The Fatal Shore", "Robert Hughes"), [{ form: "nonfiction" as const, awardName: "Duff Cooper Prize", categoryName: "Duff Cooper Prize" }]],
  ]);
  const result = buildMixedFormRecords(prize, category, [
    row({ title: "Collected Stories", rawTitle: "''Collected Stories''" }),
    row({ title: "Tarka the Otter", titleTarget: "Tarka the Otter" }),
    row({ title: "Quiet Years", authorTarget: "Author Page" }),
    row({ title: "The Fatal Shore", authors: ["Robert Hughes"] }),
    row({ title: "Conflict Book: A Novel", titleTarget: "Conflict Book" }),
    row({ title: "Unknown Thing" }),
    row({ title: "Poems of the Sea" }),
  ], { titleForms, authorArticles, singleFormIndex });

  assert.deepEqual(result.records.map((r) => [r.title, r.bookType]).sort(), [
    ["Collected Stories", "fiction"],
    ["Quiet Years", "nonfiction"],
    ["Tarka the Otter", "fiction"],
    ["The Fatal Shore", "nonfiction"],
  ]);
  assert.deepEqual(result.formEvidence, { row: 1, titleArticle: 1, authorArticle: 1, otherPrize: 1 });
  assert.deepEqual(result.poetryRows.map((r) => r.title), ["Poems of the Sea"]);
  assert.deepEqual(result.unclearFormRows.map((r) => r.title), ["Conflict Book: A Novel", "Unknown Thing"]);
  assert.ok(result.unclearFormRows[0].conflict);
  assert.match(result.records.find((r) => r.title === "The Fatal Shore")?.notes ?? "", /Duff Cooper Prize/);
});

test("the other-prize check is skipped when single-form prizes disagree", () => {
  const key = bookMatchKey("Split Decision", "Ann Writer");
  const result = buildMixedFormRecords(prize, category, [row({ title: "Split Decision", authors: ["Ann Writer"] })], {
    singleFormIndex: new Map([[key, [
      { form: "fiction" as const, awardName: "A", categoryName: "A" },
      { form: "nonfiction" as const, awardName: "B", categoryName: "B" },
    ]]]),
  });
  assert.equal(result.records.length, 0);
  assert.equal(result.unclearFormRows.length, 1);
});
