import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseCarnegieFictionRecords, parseOfficialFictionLonglist } from "./carnegie-fiction";

const prize: PrizeRegistryEntry = {
  id: "andrew-carnegie-medals",
  name: "Andrew Carnegie Medals for Excellence",
  awardType: "major_award",
  scope: "general",
  organization: "American Library Association / Reference and User Services Association",
  geography: "United States",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "carnegie-fiction",
  name: "Fiction",
  bookType: "fiction",
  officialUrl: "https://www.ala.org/rusa/awards/carnegie-medals",
  sourceUrl: "https://en.wikipedia.org/wiki/Andrew_Carnegie_Medals_for_Excellence_in_Fiction_and_Nonfiction",
  sourceLabel: "Wikipedia: Andrew Carnegie Medals for Excellence in Fiction and Nonfiction",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const wikitext = `
===Fiction===
{| class="wikitable sortable plainrowheaders"
|+Winners and finalists in fiction
! scope="col" | Year
! scope="col" | Winner
! scope="col" | Work
! scope="col" class="unsortable" | Finalists
! scope="col" class="unsortable" | {{refh}}
|-style="background:#cddeff"
! rowspan="3" style="text-align:center;"|2026
|'''{{Sortname|first=|last=|Megha|Majumdar}}'''
|'''''{{Sort|Guardian and a Thief|A Guardian and a Thief}}'''''
|'''Winner'''
|<ref name=":3">{{Cite web |title=Winners |url=https://example.org}}</ref>
|-
|{{Sortname|Agustina|Bazterrica}}, translated by Sarah Moses
|''{{Sort|Unworthy, The|[[The Unworthy]]}}''
| rowspan="2" |Finalist
| rowspan="2" |<ref name=":4"/>
|-
|{{Sortname|Han|Kang}}, translated by e. yaewon and Paige Aniyah Morris
|''[[We Do Not Part]]''
|}
=== Nonfiction ===
{| class="wikitable sortable plainrowheaders"
|+Winners and finalists in nonfiction
! Year !! Winner !! Work !! Finalists
|-
! 2026 || Someone Else || ''A Nonfiction Book'' || Winner
|}
`;

const titleFirstPage = `<h2>LONGLIST</h2><p>Fiction Longlist</p>
<p>The Unworthy</p><p>Bazterrica, Agustina.</p><p>Translated by Sarah Moses.</p><p>Published by Scribner</p>
<p>Prophet.</p><p>Blaché, Sin and Helen Macdonald.</p><p>Published by Grove</p>
<p>There Is a Rio Grande in Heaven.</p><p>Reyes, Jr., Ruben.</p><p>Published by Mariner</p>
<p>Previous element</p><p>Next element</p>
<p>Nonfiction Longlist</p><p>A Nonfiction Title.</p><p>Writer, Some.</p><p>Published by Knopf</p>`;

const authorFirstPage = `<h2>LONGLIST</h2><hr><div class="column"><h3>Fiction:</h3>
<p>Banks, Russell. <em>Lost Memory of Skin</em> (Ecco). Barnes, Julian.</p>
<p>The Sense of an Ending (Knopf). Boyle, T. C. The Harder They Come. (Ecco)</p>
<p>Fountain, Ben. Billy Lynn&rsquo;s Long Halftime Walk. (Harper/Ecco) Groff,</p>
<p>Lauren. Arcadia. (Hyperion/Voice)</p>
<p>, Anthony. All the Light We Cannot See. (Scribner)</p>
<p>Johnson, T. Geronimo. Welcome to Braggsville. (Morrow)</p>
<p>Mandel, Emily St. John. Station Eleven. (Knopf)</p>
<p>Faye, Ga&euml;l. Small Country. (Hogarth)</p>
<p>Herbert, Juli&aacute;n.</p><p>Translated by Christina MacSweeney.</p><p>Bring Me the Head of Quentin Tarantino.</p><p>(Graywolf)</p>
</div><div class="column"><h3>Nonfiction:</h3><p>Adams, Mark. Turn Right at Machu Picchu (Dutton).</p></div>`;

test("Carnegie fiction parser reads the fiction table only, with translators kept apart from authors", () => {
  const records = parseCarnegieFictionRecords(prize, category, wikitext);
  assert.deepEqual(
    records.map((record) => [record.year, record.status, record.title, record.authors, record.translators ?? []]),
    [
      [2026, "winner", "A Guardian and a Thief", ["Megha Majumdar"], []],
      [2026, "finalist", "The Unworthy", ["Agustina Bazterrica"], ["Sarah Moses"]],
      [2026, "finalist", "We Do Not Part", ["Han Kang"], ["e. yaewon", "Paige Aniyah Morris"]],
    ],
  );
  assert.ok(records.every((record) => record.bookType === "fiction"));
});

test("Carnegie fiction longlists come from official pages and skip books already ranked higher", () => {
  const records = parseCarnegieFictionRecords(prize, category, wikitext, [
    { year: 2026, url: "https://www.ala.org/carnegie-medals/2026-winners", html: titleFirstPage },
  ]);
  const longlist = records.filter((record) => record.status === "longlist");
  assert.deepEqual(
    longlist.map((record) => [record.title, record.authors, record.sourceUrl, record.sourceConfidence]),
    [
      ["Prophet", ["Sin Blaché", "Helen Macdonald"], "https://www.ala.org/carnegie-medals/2026-winners", "official"],
      ["There Is a Rio Grande in Heaven", ["Ruben Reyes Jr."], "https://www.ala.org/carnegie-medals/2026-winners", "official"],
    ],
  );
});

test("author-first ALA longlists handle merged paragraphs, initials, St., translators, and missing surnames", () => {
  const items = parseOfficialFictionLonglist(authorFirstPage);
  assert.deepEqual(
    items.map((item) => [item.title, item.authors.join("; "), item.translators.join("; ")]),
    [
      ["Lost Memory of Skin", "Russell Banks", ""],
      ["The Sense of an Ending", "Julian Barnes", ""],
      ["The Harder They Come", "T. C. Boyle", ""],
      ["Billy Lynn's Long Halftime Walk", "Ben Fountain", ""],
      ["Arcadia", "Lauren Groff", ""],
      ["Welcome to Braggsville", "T. Geronimo Johnson", ""],
      ["Station Eleven", "Emily St. John Mandel", ""],
      ["Small Country", "Gaël Faye", ""],
      ["Bring Me the Head of Quentin Tarantino", "Julián Herbert", "Christina MacSweeney"],
    ],
  );
});
