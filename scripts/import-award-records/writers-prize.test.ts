import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { type WikiArticle, bookFormsFromArticles, wikipediaUrl } from "./wiki-book-form";
import { type FormEvidence, type WritersPrizeRow, buildWritersPrizeRecords, formFromTitleLink, parseWritersPrizeRows } from "./writers-prize";

const category = (id: string, name: string, bookType: PrizeCategoryRegistryEntry["bookType"]): PrizeCategoryRegistryEntry => ({
  id,
  name,
  bookType,
  sourceUrl: "https://en.wikipedia.org/wiki/The_Writers'_Prize",
  sourceLabel: "Wikipedia: The Writers' Prize",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
});

const prize: PrizeRegistryEntry = {
  id: "writers-prize",
  name: "The Writers' Prize",
  awardType: "award",
  scope: "general",
  bookType: "mixed",
  organization: "The Literature Prize Foundation",
  geography: "United Kingdom / International",
  categories: [
    category("writers-prize-overall", "Overall prize", "mixed"),
    category("writers-prize-fiction", "Fiction", "fiction"),
    category("writers-prize-nonfiction", "Non-fiction", "nonfiction"),
  ],
};

// Trimmed from the live page. The second 2014 shortlist row is invented to cover a two-author cell.
const fixture = `
==Recipients==
{| class="wikitable sortable"
!Year
!Author
!Title
!Result
!Ref.
|- style=background:lightyellow;
! rowspan="3" |2014
|{{sortname|George|Saunders}}
|''[[Tenth of December: Stories]]''
|Winner
|<ref>{{cite news |title=George Saunders wins}}</ref>
|-
|{{sortname|Rachel|Kushner}}
|''{{Sort|Flamethrowers|[[The Flamethrowers (Kushner novel)|The Flamethrowers]]}}''
| rowspan="2" |Shortlist
| rowspan="2" |<ref name="2014short2">{{cite web |title=Shortlist}}</ref>
|-
|{{sortname|Ann|Example}} and Ben Sample
|''Two Hands''
|-
!2016
! colspan="4" |No prize awarded<ref>{{Cite news |title=Suspended}}</ref>
|- style=background:lightyellow;
! rowspan="4" |2017
|{{sortname|Hisham|Matar}}
|''{{Sort|Return: Fathers, Sons and the Land in Between|[[The Return (memoir)|The Return: Fathers, Sons and the Land in Between]]}}''
|Winner
|<ref>{{cite web |title=Matar wins}}</ref>
|-
|{{sortname|Robin|Yassin-Kassab}} and Leila Al-Shami
|''Burning Country: Syrians in Revolution and War''
| rowspan="3" |Shortlist
| rowspan="3" |<ref>{{Cite news |title=Shortlist}}</ref>
|-
|{{sortname|Francis|Spufford}}
|''[[Golden Hill (novel)|Golden Hill]]''
|-
|{{sortname|Xiaolu|Guo}}
|''[[Once Upon a Time in the East (book)|Once Upon a Time in the East: A Story of Growing Up]]''
|- style="background:lightyellow;"
! rowspan="7" |2023

|{{sortname|Margo|Jefferson }}
|''[[Constructing a Nervous System]]''
||Overall winner<br />Non-fiction winner
||<ref name="shaffi" />
|-
|{{sortname|Will|Ashon}}
|''{{Sort|Passengers|The Passengers}}''
| rowspan="1" |Non-fiction shortlist
| rowspan="1" |<ref name="short23">{{cite web |title=2023 Shortlist}}</ref>

|- style="background:lightyellow;"
|{{sortname|Michelle |de Kretser}}
|''Scary Monsters''
|rowspan="1"|Fiction winner
|rowspan="1"|<ref name="shaffi" />
|-
|{{sortname|Sara|Baume}}
|''handiwork''<!-- retain lower-case style -->
|rowspan="1"|Fiction shortlist
|rowspan="1"|<ref name=short23 />

|-style="background:lightyellow;"
|{{sortname|Victoria|Adukwei Bulley}}
|''Quiet''
|rowspan="1"|Poetry winner
|rowspan="1"|<ref name="shaffi" />
|-
|{{sortname|Fiona|Benson|Fiona Benson (poet)}}
|''Ephemeron''
|rowspan="1"|Poetry shortlist
|rowspan="1"|<ref name=short23  />
|- style=background:lightyellow;
! rowspan="3" |2024
|{{sortname|Naomi|Klein}}
|''[[Doppelganger (Klein book)|Doppelganger: A Trip into the Mirror World]]''
| rowspan="1"|Nonfiction shortlist
| rowspan="1"|<ref name="knight" />
|-

|-style="background:lightyellow;"
|{{sortname|Liz|Berry|dab=poet}}
|''{{Sort|Home Child|The Home Child}}''
| rowspan="1"|Overall winner<br />Poetry winner
| rowspan="1"|<ref name=seller24/>
|-
|}

==References==
`;

// Invented article snippets standing in for the cached Wikipedia articles.
const titleArticles: Record<string, string> = {
  "The Return (memoir)": "'''''The Return''''' is a memoir by Hisham Matar that was first published in June 2016.",
  "Golden Hill (novel)": "'''''Golden Hill''''' is a 2016 novel by the English writer Francis Spufford.",
  "Once Upon a Time in the East (book)": "'''''Once Upon a Time in the East''''' is a memoir by Chinese-born British Xiaolu Guo.",
};
const authorArticles: Record<string, string> = {
  "Robin Yassin-Kassab": "'''Robin Yassin-Kassab''' is a writer. He is the author of the non-fiction book ''Burning Country: Syrians in Revolution and War'' (2016).",
};

function article(target: string, wikitext: string): WikiArticle {
  return { target, title: target, url: wikipediaUrl(target), missing: false, redirectedAway: false, wikitext };
}

function evidenceFor(rows: WritersPrizeRow[], overrides: Record<string, string> = {}): FormEvidence {
  const texts = { ...titleArticles, ...overrides };
  const lookupRows = rows.filter((row) => row.lookup);
  const titles = new Map<string, WikiArticle>();
  for (const row of lookupRows) {
    const text = texts[row.titleTarget];
    titles.set(row.titleTarget, text
      ? article(row.titleTarget, text)
      : { target: row.titleTarget, title: row.titleTarget, url: wikipediaUrl(row.titleTarget), missing: true, redirectedAway: false });
  }
  const titleForms = bookFormsFromArticles(lookupRows.map((row) => ({ target: row.titleTarget, author: row.authors[0] })), titles);
  const authors = new Map(Object.entries(authorArticles).map(([target, text]) => [target, article(target, text)]));
  return { titleForms, authorArticles: authors };
}

function build(overrides: Record<string, string> = {}) {
  const rows = parseWritersPrizeRows(fixture);
  return buildWritersPrizeRecords(prize, rows, evidenceFor(rows, overrides));
}

test("Writers' Prize rows map to categories, statuses and forms from the row or an article", () => {
  assert.deepEqual(
    build().records.map((r) => [r.year, r.categoryId, r.status, r.bookType, r.title, r.authors.join("; "), r.notes ?? ""]),
    [
      [2024, "writers-prize-nonfiction", "shortlist", "nonfiction", "Doppelganger: A Trip into the Mirror World", "Naomi Klein", ""],
      [2023, "writers-prize-fiction", "winner", "fiction", "Scary Monsters", "Michelle de Kretser", ""],
      [2023, "writers-prize-fiction", "shortlist", "fiction", "handiwork", "Sara Baume", ""],
      [2023, "writers-prize-nonfiction", "winner", "nonfiction", "Constructing a Nervous System", "Margo Jefferson", ""],
      [2023, "writers-prize-nonfiction", "shortlist", "nonfiction", "The Passengers", "Will Ashon", ""],
      [2023, "writers-prize-overall", "winner", "nonfiction", "Constructing a Nervous System", "Margo Jefferson", ""],
      [2017, "writers-prize-overall", "winner", "nonfiction", "The Return: Fathers, Sons and the Land in Between", "Hisham Matar", ""],
      [2017, "writers-prize-overall", "shortlist", "nonfiction", "Burning Country: Syrians in Revolution and War", "Robin Yassin-Kassab; Leila Al-Shami", "Form from: https://en.wikipedia.org/wiki/Robin_Yassin-Kassab"],
      [2017, "writers-prize-overall", "shortlist", "fiction", "Golden Hill", "Francis Spufford", ""],
      [2017, "writers-prize-overall", "shortlist", "nonfiction", "Once Upon a Time in the East: A Story of Growing Up", "Xiaolu Guo", "Form from: https://en.wikipedia.org/wiki/Once_Upon_a_Time_in_the_East_(book)"],
      [2014, "writers-prize-overall", "winner", "fiction", "Tenth of December: Stories", "George Saunders", ""],
      [2014, "writers-prize-overall", "shortlist", "fiction", "The Flamethrowers", "Rachel Kushner", ""],
      [2014, "writers-prize-overall", "shortlist", "fiction", "Two Hands", "Ann Example; Ben Sample", ""],
    ],
  );
});

test("Writers' Prize leaves out poetry rows", () => {
  assert.deepEqual(
    build().skipped.map((s) => [s.year, s.reason, s.title]),
    [
      [2023, "poetry", "Quiet"],
      [2023, "poetry", "Ephemeron"],
      [2024, "poetry", "The Home Child"],
    ],
  );
});

test("Writers' Prize does not look up Folio-era or genre-category rows", () => {
  const rows = parseWritersPrizeRows(fixture);
  assert.deepEqual(
    rows.filter((row) => row.lookup).map((row) => [row.year, row.titleTarget, row.authorTarget]),
    [
      [2017, "The Return (memoir)", "Hisham Matar"],
      [2017, "Burning Country: Syrians in Revolution and War", "Robin Yassin-Kassab"],
      [2017, "Golden Hill (novel)", "Francis Spufford"],
      [2017, "Once Upon a Time in the East (book)", "Xiaolu Guo"],
    ],
  );
});

test("Writers' Prize leaves out a row whose own form and article form disagree", () => {
  const { records, skipped } = build({ "Golden Hill (novel)": "'''''Golden Hill''''' is a 2016 memoir by Francis Spufford." });
  assert.ok(!records.some((r) => r.title === "Golden Hill"));
  assert.ok(skipped.some((s) => s.title === "Golden Hill" && s.reason === "conflict"));
});

test("Writers' Prize leaves out a row with no form anywhere, skips the no-award year and leaks no markup", () => {
  const { records, skipped } = build({ "Once Upon a Time in the East (book)": "'''''Once Upon a Time in the East''''' is a book by Xiaolu Guo." });
  assert.ok(skipped.some((s) => s.title.startsWith("Once Upon a Time") && s.reason === "form_unclear"));
  assert.ok(!records.some((r) => r.year === 2016));
  for (const r of records) {
    assert.doesNotMatch(`${r.title} ${r.authors.join(" ")}`, /\[\[|\]\]|\{\{|\}\}|''|<|\|/);
  }
});

test("formFromTitleLink reads only form-naming link disambiguators", () => {
  assert.equal(formFromTitleLink("''[[Ordinary People (Evans novel)|Ordinary People]]''"), "fiction");
  assert.equal(formFromTitleLink("''[[Grand Union (short story collection)|Grand Union]]''"), "fiction");
  assert.equal(formFromTitleLink("''[[The Return (memoir)|The Return]]''"), "nonfiction");
  assert.equal(formFromTitleLink("''[[Anything Is Possible (book)|Anything Is Possible]]''"), undefined);
  assert.equal(formFromTitleLink("''Reservoir 13''"), undefined);
});

test("parseWritersPrizeRows rejects an unknown result label", () => {
  const broken = fixture.replace("| rowspan=\"1\"|Nonfiction shortlist", "| rowspan=\"1\"|Highly commended");
  assert.throws(() => parseWritersPrizeRows(broken), /unrecognised result/);
});
