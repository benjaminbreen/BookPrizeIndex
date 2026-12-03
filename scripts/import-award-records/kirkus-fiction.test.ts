import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseKirkusFictionRecords, splitCredits } from "./kirkus-fiction";

const prize: PrizeRegistryEntry = {
  id: "kirkus-prize",
  name: "Kirkus Prize",
  awardType: "major_award",
  scope: "general",
  organization: "Kirkus Reviews",
  geography: "United States",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "kirkus-fiction",
  name: "Fiction",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/Kirkus_Prize",
  sourceLabel: "Wikipedia: Kirkus Prize",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const fixture = `
==Winners and finalists==

===Fiction===
{| class="wikitable sortable mw-collapsible" width="95%" cellpadding="5"
|+Kirkus Prize for Fiction winners and finalists
|-
! scope="col" width=5% | Year
! scope="col" width=35%|  Author
! scope="col" width=50%|  Book
! scope="col" width=5% | Result
! scope="col" width=5% | {{Ref heading}}
|-
! rowspan="4" | 2015
| style=" background:lightyellow;" | '''{{Sortname|Hanya|Yanagihara}}'''
| style=" background:lightyellow;" | '''''{{Sortname|A|Little Life}}'''''
|style=" background:lightyellow;" | Winner
| <ref name="2015 Kirkus Prize">{{Cite web |title=2015 Kirkus Prize |url=https://www.kirkusreviews.com/prize/2015/}}</ref>
|-
| {{Sortname|Susan|Barker}}
| ''{{Sortname|The|Incarnations}}''
| rowspan="3" |Finalist
| rowspan="3" |<ref name="2015 Kirkus Prize" />
|-
| {{Sortname|Lucia|Berlin}}<br/>[[Stephen Emerson (author)|Stephen Emerson]] ({{Abbr|ed.|editor}})
| ''{{Sortname|A|Manual for Cleaning Women|nolink=1}}''
|-
| {{Sortname|Valeria|Luiselli}}<br/>[[Christina MacSweeney]] ({{Abbr|tr.|translator}})
| ''{{Sortname|The|Story of My Teeth}}''
|-
! rowspan="3" | 2024
| style=" background:lightyellow;" | '''{{Sortname|Percival|Everett}}'''
| style=" background:lightyellow;" | ''[[James (novel)|'''James''']]''
|style=" background:lightyellow;" | Winner
| <ref name=":0">{{Cite web |title=Winners of the 2024 Kirkus Prize Revealed}}</ref>
|-
| {{Sortname|Eduardo|Halfon}}<br/>[[Lisa Dillman]] ({{Abbr|tr.|translator}})<br/>[[Daniel Hahn]] ({{Abbr|tr.|translator}})
| ''Mourning''
| rowspan="2" |Finalist
| rowspan="2" |<ref name=":18">{{Cite web |title=Awards: Kirkus Finalists}}</ref>
|-
|{{Sortname|Brenda|Navarro}}
{{Sortname|Megan|McDowell}} ({{Abbr|tr.|translator}})
|''Eating Ashes''
|}

===Nonfiction===
{| class="wikitable sortable mw-collapsible" width="95%" cellpadding="5"
|+Kirkus Prize for Nonfiction winners and finalists
|-
! scope="col" | Year !! Author !! Book !! Result
|-
! rowspan="1" | 2015
| style=" background:lightyellow;" | '''{{Sortname|Ta-Nehisi|Coates}}'''
| style=" background:lightyellow;" | '''''[[Between the World and Me]]'''''
|style=" background:lightyellow;" | Winner
|}
`;

test("parseKirkusFictionRecords reads winners and rowspanned finalists from the fiction table only", () => {
  const records = parseKirkusFictionRecords(prize, category, fixture);
  assert.deepEqual(
    records.map((record) => [record.year, record.status, record.title, record.authors.join("; "), (record.translators ?? []).join("; ")]),
    [
      [2024, "winner", "James", "Percival Everett", ""],
      [2024, "finalist", "Eating Ashes", "Brenda Navarro", "Megan McDowell"],
      [2024, "finalist", "Mourning", "Eduardo Halfon", "Lisa Dillman; Daniel Hahn"],
      [2015, "winner", "A Little Life", "Hanya Yanagihara", ""],
      [2015, "finalist", "A Manual for Cleaning Women", "Lucia Berlin", ""],
      [2015, "finalist", "The Incarnations", "Susan Barker", ""],
      [2015, "finalist", "The Story of My Teeth", "Valeria Luiselli", "Christina MacSweeney"],
    ],
  );
  assert.ok(records.every((record) => record.bookType === "fiction" && record.categoryId === "kirkus-fiction"));
  assert.equal(records.find((record) => record.title === "A Manual for Cleaning Women")?.notes, "The source credits Stephen Emerson as editor.");
  for (const record of records) {
    assert.doesNotMatch(`${record.title} ${record.authors.join(" ")}`, /[{}[\]'<>|]|Abbr|ref/);
  }
});

test("splitCredits keeps editors and translators out of the author list", () => {
  assert.deepEqual(splitCredits("{{Sortname|Yūko|Tsushima}}<br/>[[Geraldine Harcourt]] ({{Abbr|tr.|translator}})"), {
    authors: ["Yūko Tsushima"],
    translators: ["Geraldine Harcourt"],
    editors: [],
  });
});

test("parseKirkusFictionRecords rejects two winners in one year", () => {
  const tied = fixture.replace(
    "| {{Sortname|Susan|Barker}}\n| ''{{Sortname|The|Incarnations}}''\n| rowspan=\"3\" |Finalist",
    "| {{Sortname|Susan|Barker}}\n| ''{{Sortname|The|Incarnations}}''\n| Winner\n|-\n| X Y\n| ''Z''\n| rowspan=\"3\" |Finalist",
  );
  assert.throws(() => parseKirkusFictionRecords(prize, category, tied), /2 winners/);
});
