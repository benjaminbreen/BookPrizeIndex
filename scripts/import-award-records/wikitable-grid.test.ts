import assert from "node:assert/strict";
import test from "node:test";
import {
  extractWikitableSources,
  firstPublisher,
  parseWikitableGrid,
  splitAuthorsAndTranslators,
} from "./wikitable-grid";

test("parseWikitableGrid carries rowspanned cells into the rows they cover", () => {
  const table = parseWikitableGrid(`{| class="wikitable"
! Year !! Author !! Title !! Result
|-
! rowspan="3" | 2001
| Ann Author || ''First'' || Winner
|-
| Bea Writer
| ''Second''
| rowspan="2" | Shortlist
|-
| Cy Novelist || ''Third''
|}`);
  assert.deepEqual(table.headers, ["year", "author", "title", "result"]);
  assert.deepEqual(
    table.rows.map((row) => row.cells.map((cell) => cell.text)),
    [
      ["2001", "Ann Author", "First", "Winner"],
      ["2001", "Bea Writer", "Second", "Shortlist"],
      ["2001", "Cy Novelist", "Third", "Shortlist"],
    ],
  );
  assert.equal(table.rows[2].cells[0].spanned, true);
});

test("parseWikitableGrid strips references, keeps empty cells, and reads unquoted attributes", () => {
  const table = parseWikitableGrid(`{| class="wikitable"
! Year !! Author !! Novel !! Ref
|-style="background:lightyellow;"
!rowspan=2 style=font-weight:normal|[[2025 in literature|2026]]
|{{sortname|E. L.|Doctorow|last=|first=}}* || ''Novel | With Pipe''<ref>{{cite web|title=a || b}}</ref> ||
|-
|{{sortname|2=Night Swimmers|1=The|nolink=1}} || ''Other''{{efn|A [[note]] with | pipes}} || <ref name="x"/>
|}`);
  assert.equal(table.rows[0].attrs, 'style="background:lightyellow;"');
  assert.deepEqual(table.rows[0].cells.map((cell) => cell.text), ["2026", "E. L. Doctorow*", "Novel | With Pipe", ""]);
  assert.deepEqual(table.rows[1].cells.map((cell) => cell.text), ["2026", "The Night Swimmers", "Other", ""]);
});

test("parseWikitableGrid skips a year row that holds only spanning header cells", () => {
  const table = parseWikitableGrid(`{| class="wikitable"
!Year
!Jury
!Author
!Book
!Result
|-
! rowspan="3" | 2022
! rowspan="3" | [[Juror One]]<br>[[Juror Two]]
|- style="background:#FAEB86"
| '''[[Suzette Mayr]]'''
| '''''[[The Sleeping Car Porter]]'''''
| '''Winner'''
|-
| [[Kim Fu]]
| ''Lesser Known Monsters of the 21st Century''
| Shortlist
|}`);
  const dataRows = table.rows.filter((row) => row.cells[2]?.text);
  assert.deepEqual(
    dataRows.map((row) => [row.cells[0].text, row.cells[2].text, row.cells[3].text, row.cells[4].text]),
    [
      ["2022", "Suzette Mayr", "The Sleeping Car Porter", "Winner"],
      ["2022", "Kim Fu", "Lesser Known Monsters of the 21st Century", "Shortlist"],
    ],
  );
});

test("extractWikitableSources records the heading above each top-level table", () => {
  const sources = extractWikitableSources(`== 1990s ==
{| class="wikitable"
! A
|-
| {| class="inner"
| nested
|}
|}
== 2000s ==
{| class="wikitable"
! B
|}`);
  assert.equal(sources.length, 2);
  assert.deepEqual(sources.map((source) => source.heading), ["1990s", "2000s"]);
});

test("splitAuthorsAndTranslators separates translators and pen-name notes", () => {
  assert.deepEqual(splitAuthorsAndTranslators("Han Kang, translated by e. yaewon and Paige Aniyah Morris"), {
    authors: ["Han Kang"],
    translators: ["e. yaewon", "Paige Aniyah Morris"],
  });
  assert.deepEqual(splitAuthorsAndTranslators("Ursula Vernon (as T. Kingfisher)*"), { authors: ["Ursula Vernon"], translators: [] });
  assert.deepEqual(splitAuthorsAndTranslators("Larry Niven and Jerry Pournelle"), { authors: ["Larry Niven", "Jerry Pournelle"], translators: [] });
});

test("firstPublisher keeps the first imprint without splitting commas inside links", () => {
  const cell = (raw: string) => ({ raw, text: "", header: false, attrs: "", spanned: false });
  assert.equal(firstPublisher(cell("[[Farrar, Straus and Giroux|MCD]], [[Weidenfeld & Nicolson]]")), "MCD");
  assert.equal(firstPublisher(cell("[[Tor Books]], [[Orbit Books|Orbit UK]]")), "Tor Books");
  assert.equal(firstPublisher(cell("Futura/Macdonald")), "Futura/Macdonald");
});
