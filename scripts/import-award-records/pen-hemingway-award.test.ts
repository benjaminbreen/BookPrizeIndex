import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { EXCLUDED_SOURCE_ROWS, parsePenAmericaAwardPage, parsePenHemingwayAward } from "./pen-hemingway-award";

const prize: PrizeRegistryEntry = {
  id: "pen-hemingway-award",
  name: "PEN/Hemingway Award for Debut Novel",
  awardType: "award",
  scope: "general",
  bookType: "fiction",
  organization: "PEN America",
  geography: "United States",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "pen-hemingway-award",
  name: "Debut Novel",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/PEN/Hemingway_Award_for_Debut_Novel",
  sourceLabel: "Wikipedia: PEN/Hemingway Award for Debut Novel",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

// Trimmed from the live page: a winners-only 20th-century table and a
// 21st-century table with a Result column. The 1999 two-author row is invented
// to cover author splitting.
const fixture = `
Intro.<ref>{{cite web |url=http://www.pen-ne.org/hemingway/ |title=PEN/Hemingway Award}}</ref>

==Winners==

=== 20th-century ===
{| class="wikitable sortable"
|+Award winners, 1976 to 1999<ref name=":0">{{Cite web |title=List of PEN/Hemingway Winners}}</ref>
!Year
!Author
!Title
!{{Abbreviation|Ref.|References}}
|-
!1976
|{{sortname|Loyd|Little}}
|''Parthian Shot''
|
|-
!1982
|{{sortname|Marilynne|Robinson}}
|''[[Housekeeping (novel)|Housekeeping]]''
|
|-
!1983
|{{sortname|Bobbie Ann|Mason}}
|''[[Shiloh and Other Stories]]''
|
|-
!1993
|{{sortname|Edward P. |Jones}}
|''[[Lost in the City]]''
|
|-
!1999
|{{sortname|Ann|Writer}} and {{sortname|Bo|Partner}}
|''Homestead''
|
|}<!--Note: Award year is the year the award is announced-->

=== 21st-century ===
{| class="wikitable sortable"
|+Award winners, 2000 to present<ref name=":0" />
!Year
!Author
!Title
!Result
!{{Abbreviation|Ref.|References}}
|- style="background:#cddeff"
! rowspan="3" |2001
|{{sortname|last=Sharma|first=Akhil}}
|''{{sort|Obedient Father|[[An Obedient Father]]}}''
|Winner
|
|-
|{{sortname|last=Paine|first=Tom|nolink=1}}
|''Scar Vegas and other Stories''
|Finalist
|
|-
|{{sortname|last=Goldberg|first=Myla}}
|''[[Bee Season]]''
|Runner-Up
|
|- style="background:#cddeff"
! rowspan="2" |2006
|{{sortname|last=Li|first=Yiyun}}
|{{sort|Thousand Years of Good Prayers|''[[A Thousand Years of Good Prayers (short story collection)|A Thousand Years of Good Prayers]]''}}
|Winner
|
|-
|{{sortname|last=Row|first=Jess}}
|{{sort|Train to Lo Wu|''[[The Train to Lo Wu]]''}}
|Runner-Up
|
|- style="background:#cddeff"
! rowspan="2" |2011
|{{sortname|last=Skyhorse|first=Brando}}
|''{{sort|Madonnas of Echo Park|The Madonnas of Echo Park}}''
|Winner
|
|-
|{{sortname|last=Evans|first=Danielle|link=Danielle Valore Evans}}
|''Before You Suffocate Your Own Fool Self''
|Honorable mention
|
|- style="background:#cddeff"
! rowspan="2" |2024
|{{sortname|Fuentes|Javier}}
|''Countries of Origin''
|Winner
|<ref>{{Cite web |title=Awards}}</ref>
|-
|{{sortname|last=Chong|first=Jinwoo}}
|''Flux''
|Finalist
|<ref name=":1">{{Cite web |title=Finalists}}</ref>
|-style="background:#cddeff"
! rowspan="2" |2025
|[[Michael Deagler]]
|''Early Sobrieties''
|Winner
|<ref>{{Cite web |title=Winners}}</ref>
|-
|[[Samuel Kọ́láwọ́lé]]
|''The Road to the Salt Sea''
|Finalist
|<ref name=":4" />
|}

== References ==
{{reflist}}
`;

test("parsePenHemingwayAward reads winners-only and result-column tables", () => {
  const { records } = parsePenHemingwayAward(prize, category, fixture);
  assert.deepEqual(
    records.map((r) => [r.year, r.status, r.title, r.authors.join("; "), r.notes ?? ""]),
    [
      [2025, "winner", "Early Sobrieties", "Michael Deagler", ""],
      [2025, "finalist", "The Road to the Salt Sea", "Samuel Kọ́láwọ́lé", ""],
      [2024, "finalist", "Flux", "Jinwoo Chong", ""],
      [2011, "winner", "The Madonnas of Echo Park", "Brando Skyhorse", ""],
      [2011, "honorable_mention", "Before You Suffocate Your Own Fool Self", "Danielle Evans", ""],
      [2006, "winner", "A Thousand Years of Good Prayers", "Yiyun Li", ""],
      [2006, "finalist", "The Train to Lo Wu", "Jess Row", "Source result: Runner-Up."],
      [2001, "winner", "An Obedient Father", "Akhil Sharma", ""],
      [2001, "finalist", "Bee Season", "Myla Goldberg", "Source result: Runner-Up."],
      [2001, "finalist", "Scar Vegas and other Stories", "Tom Paine", ""],
      [1999, "winner", "Homestead", "Ann Writer; Bo Partner", ""],
      [1993, "winner", "Lost in the City", "Edward P. Jones", ""],
      [1983, "winner", "Shiloh and Other Stories", "Bobbie Ann Mason", ""],
      [1982, "winner", "Housekeeping", "Marilynne Robinson", ""],
      [1976, "winner", "Parthian Shot", "Loyd Little", ""],
    ],
  );
  assert.ok(records.every((r) => r.bookType === "fiction"));
  for (const record of records) {
    for (const value of [record.title, ...record.authors]) {
      assert.doesNotMatch(value, /\[\[|\]\]|\{\{|\}\}|''|<ref|sortname/i, value);
    }
  }
});

test("parsePenHemingwayAward leaves out the 2024 row whose source name is swapped", () => {
  const { excluded } = parsePenHemingwayAward(prize, category, fixture);
  assert.deepEqual(excluded.map((r) => [r.year, r.title, r.author]), [[2024, "Countries of Origin", "Fuentes Javier"]]);
  // Once the source renders the name correctly, the row comes back.
  const fixed = fixture.replace("{{sortname|Fuentes|Javier}}", "{{sortname|Javier|Fuentes}}");
  const { records, excluded: none } = parsePenHemingwayAward(prize, category, fixed);
  assert.equal(none.length, 0);
  assert.ok(records.some((r) => r.year === 2024 && r.status === "winner" && r.authors[0] === "Javier Fuentes"));
});

// Trimmed from PEN America's award page (Wayback Machine capture, 21 December 2024).
const officialHtml = `
<p><strong>Submissions open from June 15 &#8211; August 15, 2024.</strong></p>
<h2 class="wp-block-heading is-style-background-line-gold" style="padding-top:var(--x)">2024 Award</h2>
<div class="wp-block-columns"><div class="wp-block-column" style="flex-basis:70%">
<p>To a debut novel of exceptional literary merit.</p>
<p><em><span style="font-weight: 400">Judges: Elizabeth Crane, Cleyvis Natera, Charlie Vázquez</span></em></p>
<p><strong><em>Countries of Origin, </em>Javier Fuentes (Pantheon Books)</strong></p>
<p><i><span style="font-weight: 400">From the judges’ citation:</span></i> “<em>Countries of Origin</em> is a moving story.”</p>
</div></div>
<h2 class="wp-block-heading">History</h2>`;

test("parsePenAmericaAwardPage reads the winner under the year heading", () => {
  assert.deepEqual(parsePenAmericaAwardPage(officialHtml, 2024), {
    title: "Countries of Origin",
    authors: ["Javier Fuentes"],
    publisher: "Pantheon Books",
  });
  assert.equal(parsePenAmericaAwardPage(officialHtml, 2023), undefined);
});

test("parsePenHemingwayAward rebuilds the faulty 2024 row from the official page", () => {
  const page = EXCLUDED_SOURCE_ROWS[0].officialPage!;
  const { records, excluded } = parsePenHemingwayAward(prize, category, fixture, new Map([[page.fetchUrl, officialHtml]]));
  assert.equal(excluded.length, 0);
  const row = records.find((r) => r.year === 2024 && r.status === "winner");
  assert.deepEqual(
    row && [row.title, row.authors, row.publisher, row.sourceUrl, row.sourceConfidence],
    ["Countries of Origin", ["Javier Fuentes"], "Pantheon Books", page.sourceUrl, "official"],
  );
  assert.match(row?.notes ?? "", /PEN America's award page .* renders this winner's name as "Fuentes Javier"/);
  // A page that names a different book does not replace the row.
  const other = officialHtml.replace("Countries of Origin, ", "Another Book, ");
  assert.equal(parsePenHemingwayAward(prize, category, fixture, new Map([[page.fetchUrl, other]])).excluded.length, 1);
});

test("parsePenHemingwayAward rejects an unknown result label", () => {
  const broken = fixture.replace("|Honorable mention", "|Special citation");
  assert.throws(() => parsePenHemingwayAward(prize, category, broken), /unknown result "Special citation"/);
});
