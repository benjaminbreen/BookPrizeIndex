import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { classifyMaughamForm, extractMaughamRows, parseSomersetMaughamAward } from "./somerset-maugham-award";
import { type WikiArticle, bookFormsFromArticles, wikipediaUrl } from "./wiki-book-form";

const prize: PrizeRegistryEntry = {
  id: "somerset-maugham-award",
  name: "Somerset Maugham Award",
  awardType: "award",
  scope: "general",
  bookType: "mixed",
  organization: "Society of Authors",
  geography: "United Kingdom",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "somerset-maugham-award",
  name: "Somerset Maugham Award",
  bookType: "mixed",
  sourceUrl: "https://en.wikipedia.org/wiki/Somerset_Maugham_Award",
  sourceLabel: "Wikipedia: Somerset Maugham Award",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

// Trimmed from the live page: decade tables, rowspanned years, an optional
// prize-money column, no-award years, positional and named sortname templates,
// and one invented author-only row and one invented two-author row.
const fixture = `
Intro text.<ref name="Society of Authors">{{cite web |title=The Somerset Maugham Awards}}</ref>

== List of winners ==

=== 1940s ===
{| class="wikitable sortable mw-collapsible"
|+Somerset Maugham Award winners, 1947–1949<ref name=":1" />
!Year
!Author
!Title
!Publisher
|-
![[1947 in literature|1947]]
|{{sortname|last=Barker|first=A. L.}}
|''Innocents''
|[[Hogarth Press]]
|-
![[1949 in literature|1949]]
|{{sortname|last=Henderson|first=Hamish}}
|''Elegies for the Dead in Cyrenaica''
|John Lehmann
|}
=== 1950s ===
{| class="wikitable sortable mw-collapsible"
!Year
!Author
!Title
!Publisher
!Ref.
|-
![[1950 in literature|1950]]
|{{sortname|last=Kneale|first=Nigel}}
|''Tomato Cain & Other Stories''
|Collins
|
|-
! rowspan="2" |[[1958 in literature|1958]]
|{{sortname|last=Wain|first=John}}
|''Preliminary Essays''
|Macmillan
|<ref>{{Cite web |title=Wain}}</ref>
|-
|{{sortname|last=Doe|first=Jane}} and {{sortname|last=Roe|first=Richard}}
|''Two Hands: A Novel''
|Example Press
|
|}

=== 1970s ===
{| class="wikitable sortable mw-collapsible"
!Year
!Author
!Title
!Publisher
!Ref.
|-
![[1974 in literature|1974]]
|{{sortname|last=Amis|first=Martin}}
|''{{sortname|1=The|2=Rachel Papers|nolink=|link=The Rachel Papers (novel)}}''
|[[Jonathan Cape]]
|<ref>{{Cite news |title=Amis}}</ref>
|-
![[1975 in literature|1975]]
| colspan="3" |No Award
|<ref name=":3">{{Cite web |title=AustLit}}</ref>
|-
! rowspan="2" |[[1976 in literature|1976]]
|{{sortname|last=Cooper|first=Dominic|link=Dominic Cooper (author)}}
|
|[[Chatto & Windus]]
|
|-
|{{sortname|last=McEwan|first=Ian}}
|''[[First Love, Last Rites]]''
|[[Jonathan Cape]]
|
|}

=== 2000s ===
{| class="wikitable sortable mw-collapsible"
!Year
!Author
!Title
!Publisher
!Ref.
|-
! rowspan="2" |[[2008 in literature|2008]]
|{{sortname|last=Thirlwell|first=Adam}}
|''Miss Herbert'' (US title: ''The Delighted States'')
|Cape
|
|-
|{{sortname|last=Glass|first=Rodge}}
|''Alasdair Gray: A Secretary’s Biography''
|[[Bloomsbury Publishing|Bloomsbury]]
|<ref>{{Cite news |title=Glass}}</ref>
|}
=== 2010s ===
{| class="wikitable sortable mw-collapsible"
!Year
!Author
!Title
!Publisher
!Prize
!Ref.
|-
! rowspan="2" |[[2011 in literature|2011]]
|{{sortname|last=Harris|first=Alexandra}}
|''Romantic Moderns''
|Thames and Hudson
| £3,500
|
|-
|{{sortname|last=O'Riordan|first=Adam}}
|''In the Flesh''
|Chatto Poetry
| £3,500
|<ref>{{Cite web |title=O'Riordan}}</ref>
|-
![[2012 in literature|2012]]
| colspan="4" |''No award given''
|<ref name=":3" />
|-
![[2018 in literature|2018]]
|{{sortname|last=Mozley|first=Fiona}}
|''[[Elmet (novel)|Elmet]]''
|JM Originals
| £5,250
|
|}

=== 2020s ===
{| class="wikitable"
!Year
!Author
!Title
!Publisher
!Ref.
|-
! rowspan="2" |[[2023 in literature|2023]]
|{{sortname|Moses|McKenzie}}
|{{Sort|Olive Grove in Ends, An|''An Olive Grove in Ends''}}
|Wildfire
|<ref name=":5" />
|-
|{{sortname|Mya-Rose|Craig}}
|''[[Birdgirl (book)|Birdgirl]]''
|Penguin
|<ref name=":5" />
|-
! rowspan="2" | 2025
| [[Jo Hamya]]
| ''[[The Hypocrite (novel)|The Hypocrite]]''
|
| rowspan="2" | <ref>{{Cite web|title=2025 Winners}}</ref>
|-
| [[Jason Okundaye]]
| ''Revolutionary Acts: Love & Brotherhood in Black Gay Britain''
|
|-
|}

==References==
{{Reflist}}
`;

test("parseSomersetMaughamAward emits only winners whose form the source makes plain", () => {
  const { records } = parseSomersetMaughamAward(prize, category, fixture);
  assert.deepEqual(
    records.map((r) => [r.year, r.status, r.bookType, r.title, r.authors.join("; "), r.publisher ?? ""]),
    [
      [2025, "winner", "fiction", "The Hypocrite", "Jo Hamya", ""],
      [2018, "winner", "fiction", "Elmet", "Fiona Mozley", "JM Originals"],
      [2008, "winner", "nonfiction", "Alasdair Gray: A Secretary’s Biography", "Rodge Glass", "Bloomsbury"],
      [1974, "winner", "fiction", "The Rachel Papers", "Martin Amis", "Jonathan Cape"],
      [1958, "winner", "nonfiction", "Preliminary Essays", "John Wain", "Macmillan"],
      [1958, "winner", "fiction", "Two Hands: A Novel", "Jane Doe; Richard Roe", "Example Press"],
      [1950, "winner", "fiction", "Tomato Cain & Other Stories", "Nigel Kneale", "Collins"],
    ],
  );
  assert.match(records[1].notes ?? "", /disambiguated as "\(novel\)"/);
});

test("parseSomersetMaughamAward counts what it leaves out", () => {
  const result = parseSomersetMaughamAward(prize, category, fixture);
  assert.deepEqual(result.noAwardYears, [1975, 2012]);
  assert.deepEqual(result.authorOnlyRows, [{ year: 1976, author: "Dominic Cooper" }]);
  assert.deepEqual(result.poetryRows.map((r) => r.title), ["Elegies for the Dead in Cyrenaica", "In the Flesh"]);
  assert.deepEqual(
    result.unclearFormRows.map((r) => `${r.year} ${r.title}`),
    [
      "1947 Innocents",
      "1976 First Love, Last Rites",
      "2008 Miss Herbert",
      "2011 Romantic Moderns",
      "2023 An Olive Grove in Ends",
      "2023 Birdgirl",
      "2025 Revolutionary Acts: Love & Brotherhood in Black Gay Britain",
    ],
  );
  assert.equal(result.winnerRows, result.records.length + result.poetryRows.length + result.unclearFormRows.length);
});

test("parseSomersetMaughamAward leaves no wiki markup in emitted fields", () => {
  const { records } = parseSomersetMaughamAward(prize, category, fixture);
  for (const record of records) {
    for (const value of [record.title, record.publisher ?? "", ...record.authors]) {
      assert.doesNotMatch(value, /\[\[|\]\]|\{\{|\}\}|''|<ref|sortname/i, value);
    }
  }
});

test("classifyMaughamForm never guesses and treats mixed signals as unclear", () => {
  assert.equal(classifyMaughamForm("''[[Birdgirl (book)|Birdgirl]]''", "Birdgirl", "Penguin").form, "unclear");
  assert.equal(classifyMaughamForm("''Bad Diaspora Poems''", "Bad Diaspora Poems", "").form, "poetry");
  assert.equal(classifyMaughamForm("''[[Homegoing (Gyasi novel)|Homegoing]]''", "Homegoing", "").form, "fiction");
  assert.equal(classifyMaughamForm("''Selected Stories''", "Selected Stories", "Cape Poetry").form, "unclear");
  // "And Other Stories" as a publisher name says nothing about the book.
  assert.equal(classifyMaughamForm("''Keeping the House''", "Keeping the House", "And Other Stories").form, "unclear");
});

const wiki = (target: string, wikitext?: string): WikiArticle => ({
  target,
  title: target,
  url: wikipediaUrl(target),
  missing: !wikitext,
  redirectedAway: false,
  ...(wikitext ? { wikitext } : {}),
});

test("parseSomersetMaughamAward reads form from linked articles when the row is silent", () => {
  const { rows } = extractMaughamRows(fixture);
  assert.equal(rows.find((r) => r.title === "First Love, Last Rites")?.titleTarget, "First Love, Last Rites");
  assert.equal(rows.find((r) => r.title === "Innocents")?.authorTarget, "A. L. Barker");
  const articles = new Map<string, WikiArticle>([
    ["First Love, Last Rites", wiki("First Love, Last Rites", "'''''First Love, Last Rites''''' is a collection of short stories by [[Ian McEwan]].")],
    // The row says fiction (a "(novel)" link); this article disagrees, so the row is left out.
    ["The Rachel Papers (novel)", wiki("The Rachel Papers (novel)", "'''''The Rachel Papers''''' is a memoir by Martin Amis.")],
    ["Birdgirl (book)", wiki("Birdgirl (book)", "'''''Birdgirl''''' is a 2022 memoir by Mya-Rose Craig.")],
    // A film article gives nothing, so it neither confirms nor contradicts the row.
    ["Elmet (novel)", wiki("Elmet (novel)", "{{Infobox film}}\n'''''Elmet''''' is a 2030 film by Fiona Mozley.")],
  ]);
  const titleForms = bookFormsFromArticles(
    rows.filter((r) => r.titleTarget).map((r) => ({ target: r.titleTarget!, author: r.authors[0] })),
    articles,
  );
  const authorArticles = new Map<string, WikiArticle>([
    ["A. L. Barker", wiki("A. L. Barker", "'''A. L. Barker''' was an English writer. She won the first Somerset Maugham Award with her collection of short stories called ''Innocents''.")],
    ["Alexandra Harris", wiki("Alexandra Harris", "'''Alexandra Harris''' is a critic. She won the Guardian First Book Award for ''Romantic Moderns''.")],
  ]);
  const result = parseSomersetMaughamAward(prize, category, fixture, { titleForms, authorArticles });
  const byTitle = new Map(result.records.map((r) => [r.title, r]));
  assert.equal(byTitle.get("First Love, Last Rites")?.bookType, "fiction");
  assert.equal(byTitle.get("First Love, Last Rites")?.notes, "Form from: https://en.wikipedia.org/wiki/First_Love%2C_Last_Rites");
  assert.equal(byTitle.get("Birdgirl")?.bookType, "nonfiction");
  assert.equal(byTitle.get("Innocents")?.bookType, "fiction");
  assert.equal(
    byTitle.get("Innocents")?.notes,
    "Form from: https://en.wikipedia.org/wiki/A._L._Barker (the author's article calls it \"her collection of short stories\").",
  );
  assert.equal(byTitle.get("Elmet")?.bookType, "fiction");
  assert.equal(byTitle.has("The Rachel Papers"), false);
  assert.equal(byTitle.has("Romantic Moderns"), false);
  assert.deepEqual(result.unclearFormRows.filter((r) => r.conflict).map((r) => r.title), ["The Rachel Papers"]);
  assert.deepEqual(result.formEvidence, { row: 6, titleArticle: 2, authorArticle: 1 });
});
