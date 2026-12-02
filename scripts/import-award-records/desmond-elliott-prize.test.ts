import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseDesmondElliottPrizeRecords } from "./desmond-elliott-prize";

const prize: PrizeRegistryEntry = {
  id: "desmond-elliott-prize",
  name: "Desmond Elliott Prize",
  awardType: "award",
  scope: "general",
  bookType: "fiction",
  organization: "Desmond Elliott Charitable Trust",
  geography: "United Kingdom",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "desmond-elliott-prize",
  name: "Desmond Elliott Prize",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/Desmond_Elliott_Prize",
  sourceLabel: "Wikipedia: Desmond Elliott Prize",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const fixture = `
== Winners and shortlists ==
{| class="wikitable sortable mw-collapsible"
|-
! Year || Author || Book || Publisher
!Ref.
|-style="background:#cddeff"
! rowspan="3" | 2021
| {{Sortname|first=A. K.|last=Blakemore}} || ''The Manningtree Witches'' || [[Granta]]
|<ref>{{cite web |title=AK Blakemore wins}}</ref>
|-
| {{Sortname|first=Rebecca|last=Watson|link=Rebecca Watson (writer)}}|| ''little scratch''<!-- leave stylize low case -->|| [[Faber & Faber]]
|
|-
| {{Sortname|first=Eley|last=Williams}}||''The Liar's Dictionary''|| [[William Heinemann]]
|
|-style="background:#cddeff"
! rowspan="3" |2022
|{{Sortname|first=Maddie|last=Mortimer}}
|''[[Maps of Our Spectacular Bodies]]''
|[[Picador (imprint)|Picador]]
|<ref>{{Cite web |title=Mortimer wins}}</ref>
|-
|{{Sortname|first=Luke|last=Cassidy}}
|''Iron Annie''
|[[Bloomsbury Publishing|Bloomsbury]]
|<ref name=":6">{{Cite web |title=Shortlist}}</ref>
|}

==References==
`;

test("parseDesmondElliottPrizeRecords treats the shaded first row of each year as the winner", () => {
  const records = parseDesmondElliottPrizeRecords(prize, category, fixture);
  assert.deepEqual(
    records.map((record) => [record.year, record.status, record.title, record.authors.join("; "), record.publisher]),
    [
      [2022, "winner", "Maps of Our Spectacular Bodies", "Maddie Mortimer", "Picador"],
      [2022, "shortlist", "Iron Annie", "Luke Cassidy", "Bloomsbury"],
      [2021, "winner", "The Manningtree Witches", "A. K. Blakemore", "Granta"],
      [2021, "shortlist", "little scratch", "Rebecca Watson", "Faber & Faber"],
      [2021, "shortlist", "The Liar's Dictionary", "Eley Williams", "William Heinemann"],
    ],
  );
});

test("parseDesmondElliottPrizeRecords refuses a year group without the winner shading", () => {
  const broken = fixture.replace('|-style="background:#cddeff"\n! rowspan="3" |2022', '|-\n! rowspan="3" |2022');
  assert.throws(() => parseDesmondElliottPrizeRecords(prize, category, broken), /not marked as the winner/);
});
