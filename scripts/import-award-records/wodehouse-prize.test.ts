import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import type { BookFormLookup, WikiArticle } from "./wiki-book-form";
import { extractWodehouseRows, parseWodehousePrize } from "./wodehouse-prize";

const prize: PrizeRegistryEntry = {
  id: "wodehouse-prize",
  name: "Bollinger Everyman Wodehouse Prize",
  awardType: "award",
  scope: "general",
  bookType: "fiction",
  organization: "Bollinger, Everyman's Library and the P. G. Wodehouse Estate",
  geography: "United Kingdom",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "wodehouse-prize",
  name: "Comic Fiction",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/Bollinger_Everyman_Wodehouse_Prize",
  sourceLabel: "Wikipedia: Bollinger Everyman Wodehouse Prize",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const fixture = `
==Winners and shortlists==
The judges for the inaugural award were [[Stephen Fry]].<ref name=":8">{{Cite journal |title='Everyman' a winner}}</ref>
{| class="wikitable sortable mw-collapsible" width="90%"
! scope="col" width="5%" | Year
! scope="col" width="25%" | Author(s)
! scope="col" width="40%" | Title
! scope="col" width="25%" | Publisher
! scope="col" width="5%" class="unsortable" | Result
!{{Abbr|Ref.|Reference}}
|- style="background:#cddeff"
! rowspan="2" |[[2000 in literature|2000]]
|'''{{sortname|last=Jacobson|first= Howard}}'''
|'''''{{sort|1=Mighty Walzer|2=The Mighty Walzer }}'''''
|'''[[Jonathan Cape]]'''
|'''Winner'''
|<ref>{{cite web |title=Clipboard Archive}}</ref>
|-
|{{sortname|last=Fielding|first=Helen}}
|''[[Bridget Jones: The Edge of Reason (novel)|Bridget Jones: The Edge of Reason]]''
|[[Viking Press]]
| rowspan="1" |Shortlisted
| rowspan="1" |<ref name=":8"/>
|- style="background:#cddeff"
![[2001 in literature|2001]]
|'''{{sortname|last=Coe|first=Jonathan}}'''
|'''{{sort|1=Rotters' Club|2=[[The Rotters' Club (novel)|The Rotters' Club]] }}'''
|'''[[Viking Press]]'''
|'''Winner'''
|<ref>{{Cite news |title=Fast Times}}</ref>
|- style="background:#cddeff"
! rowspan="3" |[[2002 in literature|2002]]
|'''{{sortname|last=Frayn|first=Michael}}'''
|''[[Spies (novel)|'''Spies''']]''
|'''[[Faber and Faber]]'''
|'''Winner'''
|
|-
|{{sortname|last=Gorman|first=Dave}} & [[Danny Wallace (humorist)|Danny Wallace]]
|''[[Are You Dave Gorman?]]''
|[[Ebury Publishing|Ebury]]
| rowspan="2" |Shortlisted
| rowspan="2" |<ref>{{Cite news |title=THE BROWSER}}</ref>
|-
|[[Will Ferguson]]
|''Happiness™''
|[[Canongate Books|Canongate]]
|-
|{{sortname|last=Eagleton|first=Terry}}
|''{{sort|1=Gatekeeper|2=The Gatekeeper }}''
|[[St. Martin's Press]]
|- style="background:#cddeff"
! rowspan="3" |[[2016 in literature|2016]]
|'''{{sortname|last=Murray|first=Paul|dab=author}}'''
|'''''{{sort|1=Mark and the Void|2=The Mark and the Void }}'''''
|'''[[Penguin Books]]'''
| rowspan="2" |'''Winner (tie)'''
| rowspan="2" |<ref>{{cite news |title=Tie}}</ref>
|- style="background:#cddeff"
|'''{{sortname|last=Rothschild|first=Hannah|link=Hannah Rothschild (film maker)}}'''
|'''''{{sort|1=Improbability of Love|2=The Improbability of Love }}'''''
|[[Bloomsbury Publishing|'''Bloomsbury''']]
|-
|{{sortname|last=O'Farrell|first=John|dab=author}}
|''There's Only Two David Beckhams''
|Black Swan, [[Transworld (publisher)|Transworld]]
|Shortlisted
|<ref>{{cite news |title=Shortlist}}</ref>
|-
![[2018 in literature|2018]]
| colspan="4" |'''Not awarded'''
|<ref>{{cite news |title=No award}}</ref>
|- style="background:#cddeff"
! rowspan="2" |[[2024 in literature|2024]]
|'''[[Ferdia Lennon]]'''
|'''''[[Glorious Exploits]]'''''
|'''Fig Tree'''
|'''Winner'''
|<ref>{{cite news |title=Winner}}</ref>
|-
|{{sortname|last=Sugden|first=Jen}}<br>and Chris Sugden
|''High Vaultage''
|[[Gollancz Books|Gollancz]]
| rowspan="1" |Shortlisted
| rowspan="1" |<ref>{{cite news |title=Shortlist}}</ref>
|-
|-
! rowspan="1" |[[2026 in literature|2026]]

|{{sortname|last=Awad|first=Mona}}
|''We Love You, Bunny''
|[[Simon & Schuster]]
| rowspan="1" |Shortlisted
| rowspan="1" |<ref>{{cite news |title=2026 shortlist}}</ref>
|}

== References ==
{{Reflist}}
`;

test("parseWodehousePrize reads winners, carried shortlist results, ties and no-award years", () => {
  const { records, noAwardYears } = parseWodehousePrize(prize, category, fixture);
  assert.deepEqual(
    records.map((record) => [record.year, record.status, record.title, record.authors.join("; "), record.publisher]),
    [
      [2026, "shortlist", "We Love You, Bunny", "Mona Awad", "Simon & Schuster"],
      [2024, "winner", "Glorious Exploits", "Ferdia Lennon", "Fig Tree"],
      [2024, "shortlist", "High Vaultage", "Jen Sugden; Chris Sugden", "Gollancz"],
      [2016, "co_winner", "The Improbability of Love", "Hannah Rothschild", "Bloomsbury"],
      [2016, "co_winner", "The Mark and the Void", "Paul Murray", "Penguin Books"],
      [2016, "shortlist", "There's Only Two David Beckhams", "John O'Farrell", "Black Swan, Transworld"],
      [2002, "winner", "Spies", "Michael Frayn", "Faber and Faber"],
      [2002, "shortlist", "Are You Dave Gorman?", "Dave Gorman; Danny Wallace", "Ebury"],
      [2002, "shortlist", "Happiness™", "Will Ferguson", "Canongate"],
      [2002, "shortlist", "The Gatekeeper", "Terry Eagleton", "St. Martin's Press"],
      [2001, "winner", "The Rotters' Club", "Jonathan Coe", "Viking Press"],
      [2000, "winner", "The Mighty Walzer", "Howard Jacobson", "Jonathan Cape"],
      [2000, "shortlist", "Bridget Jones: The Edge of Reason", "Helen Fielding", "Viking Press"],
    ],
  );
  assert.deepEqual(noAwardYears, [2018]);
  for (const record of records) {
    assert.equal(record.bookType, "fiction");
    assert.doesNotMatch(`${record.title} ${record.authors.join(" ")} ${record.publisher ?? ""}`, /''|\[\[|\{\{|<ref|<br/);
  }
});

test("parseWodehousePrize refuses an unrecognised result", () => {
  const broken = fixture.replace("|'''Winner'''\n|\n", "|'''Highly commended'''\n|\n");
  assert.throws(() => parseWodehousePrize(prize, category, broken), /unrecognised result/);
});

const article = (target: string, wikitext: string): WikiArticle => ({
  target,
  title: target,
  url: `https://en.wikipedia.org/wiki/${target.replace(/ /g, "_")}`,
  missing: false,
  redirectedAway: false,
  wikitext,
});

test("extractWodehouseRows takes link targets from the title and the first author only", () => {
  const { rows } = extractWodehouseRows(fixture);
  const gorman = rows.find((row) => row.title === "Are You Dave Gorman?");
  assert.equal(gorman?.titleTarget, "Are You Dave Gorman?");
  assert.equal(gorman?.authorTarget, "Dave Gorman");
  const gatekeeper = rows.find((row) => row.title === "The Gatekeeper");
  assert.equal(gatekeeper?.titleTarget, undefined);
  assert.equal(gatekeeper?.authorTarget, "Terry Eagleton");
});

test("parseWodehousePrize sets nonfiction only on article evidence and keeps poetry or drama rows as fiction", () => {
  const titleForms = new Map<string, BookFormLookup>([
    ["Spies (novel)", { usable: true, form: "fiction", url: "https://en.wikipedia.org/wiki/Spies_(novel)" }],
    ["Are You Dave Gorman?", { usable: true, form: "nonfiction", url: "https://en.wikipedia.org/wiki/Are_You_Dave_Gorman%3F" }],
    ["Glorious Exploits", { usable: true, form: "drama", url: "https://en.wikipedia.org/wiki/Glorious_Exploits" }],
  ]);
  const authorArticles = new Map<string, WikiArticle>([
    ["Terry Eagleton", article("Terry Eagleton", "He was an altar boy, a role referred to in the title of his memoir ''The Gatekeeper'' (2002).")],
    ["Will Ferguson", article("Will Ferguson", "Ferguson is a Canadian writer.")],
  ]);
  const { records, nonfictionRows, poetryOrDramaRows } = parseWodehousePrize(prize, category, fixture, { titleForms, authorArticles });
  const byTitle = new Map(records.map((record) => [record.title, record]));

  assert.equal(byTitle.get("Spies")?.bookType, "fiction");
  assert.equal(byTitle.get("Spies")?.notes, undefined);
  assert.equal(byTitle.get("Are You Dave Gorman?")?.bookType, "nonfiction");
  assert.equal(byTitle.get("Are You Dave Gorman?")?.notes, "Form from: https://en.wikipedia.org/wiki/Are_You_Dave_Gorman%3F");
  assert.equal(byTitle.get("The Gatekeeper")?.bookType, "nonfiction");
  assert.match(byTitle.get("The Gatekeeper")?.notes ?? "", /^Form from: https:\/\/en\.wikipedia\.org\/wiki\/Terry_Eagleton \(the author's article calls it "[^"]*memoir"\)\.$/);
  assert.equal(byTitle.get("Happiness™")?.bookType, "fiction");
  assert.equal(byTitle.get("Glorious Exploits")?.bookType, "fiction");
  assert.deepEqual(nonfictionRows.map((row) => row.title).sort(), ["Are You Dave Gorman?", "The Gatekeeper"]);
  assert.deepEqual(poetryOrDramaRows.map((row) => [row.title, row.form]), [["Glorious Exploits", "drama"]]);
});
