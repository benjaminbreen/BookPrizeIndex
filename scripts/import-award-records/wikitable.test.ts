import assert from "node:assert/strict";
import test from "node:test";
import { extractWikitables, parseAwardRowsFromWikitable, parseWikitableRows, stripWikiNotes } from "./wikitable";

test("parseWikitableRows keeps row attributes, header flags, inline cells, and empty cells", () => {
  const [table] = extractWikitables(stripWikiNotes(`
{| class="wikitable"
! Year || Author || Book
|-style="background:#cddeff"
! rowspan="2" | 2021
| {{Sortname|first=A. K.|last=Blakemore}} || ''Title''<ref>note</ref> ||
|-
| rowspan="2" |Shortlist{{efn|A {{nested}} note}}
|}
`));
  const rows = parseWikitableRows(table);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].attributes, 'style="background:#cddeff"');
  assert.deepEqual(rows[0].cells.map((cell) => [cell.header, cell.text]), [
    [true, "2021"],
    [false, "{{Sortname|first=A. K.|last=Blakemore}}"],
    [false, "''Title''"],
    [false, ""],
  ]);
  assert.deepEqual(rows[1].cells.map((cell) => cell.text), ["Shortlist"]);
});

test("parses article-prefix and display-value sort templates without leaking parameters", () => {
  const rows = parseAwardRowsFromWikitable(`
{| class="wikitable"
! Year
! Author
! Title
! Result
|-
! 2020
| Example Author
| {{sort|1=A|2=Disappearance in Damascus}}
| Winner
|-
! 2021
| Another Author
| {{sort|1=Geography of Blood|2=''[[A Geography of Blood]]''}}
| Winner
|}
`);

  assert.deepEqual(rows.map((row) => row.title), [
    "A Disappearance in Damascus",
    "A Geography of Blood",
  ]);
});

test("does not split sort-template parameters at pipes inside wiki links", () => {
  const rows = parseAwardRowsFromWikitable(`
{| class="wikitable"
! Year
! Author
! Title
! Result
|-
! 2022
| Example Author
| {{Sort|Betrayal, The|''[[The Betrayal (novel)|The Betrayal]]''}}
| Shortlist
|}
`);

  assert.equal(rows[0]?.title, "The Betrayal");
});
