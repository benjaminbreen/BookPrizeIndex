import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import {
  type DylanThomasRow,
  type FormEvidence,
  buildDylanThomasPrizeRecords,
  formFromRow,
  parseDylanThomasPrizeRows,
} from "./dylan-thomas-prize";
import { type WikiArticle, bookFormsFromArticles, wikipediaUrl } from "./wiki-book-form";

const prize: PrizeRegistryEntry = {
  id: "dylan-thomas-prize",
  name: "Dylan Thomas Prize",
  awardType: "award",
  scope: "general",
  bookType: "mixed",
  organization: "Swansea University",
  geography: "United Kingdom / International",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "dylan-thomas-prize",
  name: "Dylan Thomas Prize",
  bookType: "mixed",
  sourceUrl: "https://en.wikipedia.org/wiki/Dylan_Thomas_Prize",
  sourceLabel: "Wikipedia: Dylan Thomas Prize",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

// Trimmed from the live page. Invented for coverage: the third 2021 shortlist row (two authors)
// and the (novel) link on Nick Laird's second title.
const fixture = `
==Recipients==
{| class="wikitable sortable"
|+Dylan Thomas Prize recipients
!Year
!Author
!Title
!Publisher
!Result
!Ref.
|- style="background:lightyellow"
! rowspan="3" |2006
|{{sortname|Rachel|Trezise}}
|''Fresh Apples''
|
|Winner
|<ref>{{cite news|title=Welsh novelist is first winner}}</ref>
|-
|{{sortname|Liza|Ward}}
|''[[Outside Valentine]]''
|
| rowspan="2" |Shortlist
| rowspan="2" |<ref>{{cite news|title=Shortlist}}</ref>
|-
|{{sortname|Nick|Laird}}
|''Utterly Monkey'' and ''[[To a Fault (novel)|To a Fault]]''
|
|- style="background:lightyellow"
! rowspan="2" |2014
|{{sortname|Joshua|Ferris}}
|''[[To Rise Again at a Decent Hour]]''
|
|Winner
|<ref name="dylanthomas2014">x</ref>
|-
|{{sortname|Owen|Sheers}}
|''Mametz''
|
| rowspan="1" |Shortlist
| rowspan="1" |<ref name="DylanThomas2014">x</ref>
|- style="background:lightyellow"
! rowspan="6" |2017
|{{sortname|Fiona|McFarlane}}
|''The High Places''
|[[Farrar, Straus and Giroux|Farrar, Straus & Giroux]]
|Winner
|
|-
|{{sortname|Anuk|Arudpragasam}}
|''[[The Story of a Brief Marriage]]''
|[[Granta]]|
|rowspan="3" |Shortlist
| rowspan="3" |<ref name="2017short">{{cite web |title=2017}}</ref>
|-
|{{sortname|Luke|Kennard|Luke Kennard (poet)}}
|''Cain''
|Penned in the Margins
|-
|{{sortname|Callan|Wink}}
|''Dog Run Moon: Stories''
|[[Granta]]
|-
|{{sortname|Jonathan Safran|Foer}}
|''[[Here I Am (novel)|Here I Am]]''
|[[Farrar, Straus and Giroux|Farrar, Straus & Giroux]]
| rowspan="1" |Longlist
| rowspan="1" |<ref>longlist</ref>
|- style="background:lightyellow"
! rowspan="4" |2021
|{{sortname|Raven|Leilani}}
|''[[Luster (novel)|Luster]]''
|[[Picador (imprint)|Picador]] / [[Farrar, Straus and Giroux]]
|Winner
|<ref>{{cite web|title=Leilani wins}}</ref>
|-
|{{sortname|Dima|Alzayat}}
|''Alligator and Other Stories''
|[[Picador (imprint)|Picador]] / [[Farrar, Straus and Giroux]]
| rowspan="3" |Shortlist
| rowspan="3" |<ref>{{Cite web|title=Shortlist}}</ref>
|-
|{{sortname|Ann|Example}} and Ben Sample
|''[[Shared Rooms (novel)|Shared Rooms]]''
|[[Granta]]
|-
|{{sortname|Catherine|Lacey|Catherine Lacey (author)}}
|''Pew''
|[[Granta]]
|-
|- style="background:lightyellow"
! rowspan="2" | 2025
| {{Sortname|first=Yasmin|last= Zaher}}
| ''{{Sort|Coin, The|The Coin}}''
|
|Winner
|<ref>{{Cite news |title=Zaher}}</ref>
|-
| {{Sortname|first=|last=|Colwill|Brown|Colwill Brown|nolink=}}|| ''We Pretty Pieces of Flesh'' || [[Chatto & Windus]]
| rowspan="1" |Shortlist|| rowspan="1" | <ref>{{Cite web |title=2025 Shortlist}}</ref>
|}

==References==
`;

// Invented article snippets standing in for the cached Wikipedia articles.
const titleArticles: Record<string, string> = {
  "Outside Valentine": "'''''Outside Valentine''''' is the 2004 debut novel of American author Liza Ward.",
  "To Rise Again at a Decent Hour": "'''''To Rise Again at a Decent Hour''''' is a novel by the American writer Joshua Ferris.",
  "The Story of a Brief Marriage": "'''''The Story of a Brief Marriage''''' is the debut novel by Anuk Arudpragasam.",
  "Luster (novel)": "'''''Luster''''' is a 2020 debut novel by Raven Leilani.",
  "Shared Rooms (novel)": "'''''Shared Rooms''''' is a 2020 memoir by Ann Example.",
};
const authorArticles: Record<string, string> = {
  "Rachel Trezise": "'''Rachel Trezise''' is a Welsh writer. Her debut collection of short stories, ''Fresh Apples'', won the prize.",
  "Owen Sheers": "'''Owen Sheers''' is a Welsh poet. In 2014 his site-specific play ''Mametz'' was produced.",
  "Luke Kennard (poet)": "'''Luke Kennard''' is a British poet. His poetry collection ''Cain'' appeared in 2016.",
  "Catherine Lacey (author)": "'''Catherine Lacey''' is an American writer. Lacey's 2020 novel ''Pew'' was shortlisted.",
  "Yasmin Zaher": "'''Yasmin Zaher''' is a Palestinian writer. Her debut novel, ''The Coin'', was published in 2024.",
};

function article(target: string, wikitext: string): WikiArticle {
  return { target, title: target, url: wikipediaUrl(target), missing: false, redirectedAway: false, wikitext };
}

function evidenceFor(rows: DylanThomasRow[]): FormEvidence {
  const titles = new Map<string, WikiArticle>();
  for (const row of rows) {
    const text = titleArticles[row.titleTarget];
    titles.set(row.titleTarget, text
      ? article(row.titleTarget, text)
      : { target: row.titleTarget, title: row.titleTarget, url: wikipediaUrl(row.titleTarget), missing: true, redirectedAway: false });
  }
  const titleForms = bookFormsFromArticles(rows.map((row) => ({ target: row.titleTarget, author: row.authors[0] })), titles);
  const authors = new Map(Object.entries(authorArticles).map(([target, text]) => [target, article(target, text)]));
  return { titleForms, authorArticles: authors };
}

function build() {
  const parsed = parseDylanThomasPrizeRows(fixture);
  const built = buildDylanThomasPrizeRecords(prize, category, parsed.rows, evidenceFor(parsed.rows));
  return { records: built.records, skipped: [...parsed.skipped, ...built.skipped] };
}

test("Dylan Thomas rows take their form from the row, then the title article, then the author article", () => {
  assert.deepEqual(
    build().records.map((r) => [r.year, r.status, r.bookType, r.title, r.authors.join("; "), r.publisher ?? "", r.notes ?? ""]),
    [
      [2025, "winner", "fiction", "The Coin", "Yasmin Zaher", "", "Form from: https://en.wikipedia.org/wiki/Yasmin_Zaher"],
      [2021, "winner", "fiction", "Luster", "Raven Leilani", "Picador / Farrar, Straus and Giroux", ""],
      [2021, "shortlist", "fiction", "Alligator and Other Stories", "Dima Alzayat", "Picador / Farrar, Straus and Giroux", ""],
      [2021, "shortlist", "fiction", "Pew", "Catherine Lacey", "Granta", "Form from: https://en.wikipedia.org/wiki/Catherine_Lacey_(author)"],
      [2017, "shortlist", "fiction", "Dog Run Moon: Stories", "Callan Wink", "Granta", ""],
      [2017, "shortlist", "fiction", "The Story of a Brief Marriage", "Anuk Arudpragasam", "Granta", "Form from: https://en.wikipedia.org/wiki/The_Story_of_a_Brief_Marriage"],
      [2014, "winner", "fiction", "To Rise Again at a Decent Hour", "Joshua Ferris", "", "Form from: https://en.wikipedia.org/wiki/To_Rise_Again_at_a_Decent_Hour"],
      [2006, "winner", "fiction", "Fresh Apples", "Rachel Trezise", "", "Form from: https://en.wikipedia.org/wiki/Rachel_Trezise"],
      [2006, "shortlist", "fiction", "Outside Valentine", "Liza Ward", "", "Form from: https://en.wikipedia.org/wiki/Outside_Valentine"],
    ],
  );
});

test("Dylan Thomas left-out rows are reported by reason", () => {
  assert.deepEqual(
    build().skipped.map((s) => [s.year, s.reason, s.title]),
    [
      [2006, "two_titles", "Utterly Monkey and To a Fault"],
      [2017, "longlist", "Here I Am"],
      [2014, "drama", "Mametz"],
      [2017, "form_unclear", "The High Places"],
      [2017, "poetry", "Cain"],
      [2021, "conflict", "Shared Rooms"],
      [2025, "form_unclear", "We Pretty Pieces of Flesh"],
    ],
  );
});

test("parseDylanThomasPrizeRows reads link targets, the blank-first Sortname, and leaks no markup", () => {
  const { rows } = parseDylanThomasPrizeRows(fixture);
  const brown = rows.find((row) => row.title === "We Pretty Pieces of Flesh");
  assert.deepEqual(brown?.authors, ["Colwill Brown"]);
  assert.equal(brown?.authorTarget, "Colwill Brown");
  assert.equal(rows.find((row) => row.title === "Luster")?.titleTarget, "Luster (novel)");
  assert.equal(rows.find((row) => row.title === "Fresh Apples")?.titleTarget, "Fresh Apples");
  for (const r of build().records) {
    assert.doesNotMatch(`${r.title} ${r.authors.join(" ")} ${r.publisher ?? ""}`, /\[\[|\]\]|\{\{|\}\}|''|<|\|/);
  }
});

test("formFromRow ignores ambiguous disambiguators", () => {
  assert.equal(formFromRow("''[[Inland (Obreht novel)|Inland]]''", "Inland"), "fiction");
  assert.equal(formFromRow("''[[Battleborn (book)|Battleborn]]''", "Battleborn"), undefined);
  assert.equal(formFromRow("''The Fat Artist and Other Stories''", "The Fat Artist and Other Stories"), "fiction");
  assert.equal(formFromRow("''Kumukanda''", "Kumukanda"), undefined);
});

test("parseDylanThomasPrizeRows rejects an unknown result label", () => {
  const broken = fixture.replace("| rowspan=\"1\" |Longlist", "| rowspan=\"1\" |Special mention");
  assert.throws(() => parseDylanThomasPrizeRows(broken), /unrecognised result/);
});
