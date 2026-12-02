import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseDublinLiteraryAwardRecords } from "./dublin-literary-award";

const prize: PrizeRegistryEntry = {
  id: "dublin-literary-award",
  name: "Dublin Literary Award",
  awardType: "major_award",
  scope: "general",
  bookType: "fiction",
  organization: "Dublin City Public Libraries and Archive",
  geography: "Ireland / International",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "dublin-literary-award",
  name: "Dublin Literary Award",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/Dublin_Literary_Award",
  sourceLabel: "Wikipedia: Dublin Literary Award",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const fixture = `
===Winners and shortlists===
==== 1990s ====
{| class="wikitable sortable mw-collapsible"
|+Dublin Literary Award winners and finalists, 1996–1999<ref name=":20">{{Cite web |title=Books}}</ref>
! scope="col" | Year
! scope="col" | Author
! scope="col" | Title
! scope="col" | Translator
! scope="col" | Language
! scope="col" | Result
! scope="col" | {{Ref heading}}
|-style=background:#cddeff
! rowspan="3" |[[1997 in literature|1997]]
|{{sortname|last=Marías|first=Javier}}
|''{{sortname|1=A|2=Heart So White}}''<br><small>''Corazón tan blanco''</small>
|{{sortname|last=Jull Costa|first=Margaret}}
|[[Spanish language|Spanish]]
|Winner
|<ref>{{Cite news |title=Spaniard awarded}}</ref>
|-
|{{sortname|last=Alexie|first=Sherman}}
|''[[Reservation Blues]]''
|{{N/A}}
|English
|Shortlist
|
|-
|{{sortname|last=Duong|first=Thu Huong}}
|''Novel Without a Name''<br><small>''Tiểu thuyết vô đề''</small>
|{{sortname|last=Phan|first=Huy Duong|nolink=1}} &<br>{{sortname|last=McPherson|first=Nina|nolink=1}}
|Vietnamese
|Shortlist
|
|}

==== 2020s ====
{| class="wikitable"
! scope="col" | Year
! scope="col" | Author
! scope="col" | Title
! scope="col" | Translator
! scope="col" | Language
! scope="col" | Result
! scope="col" | {{Ref heading}}
|-style=background:#cddeff
! rowspan="2" |[[2020 in literature|2020]]
|{{sortname|last=Burns|first=Anna}}
|''[[Milkman (novel)|Milkman]]''
|Winner
|
|-
|{{sortname|last=Nunez|first=Sigrid}}
|''{{sortname|1=The|2=Friend|link=The Friend (novel)}}'' {{double dagger}}
|{{N/A}}
|English
|Shortlist
|<ref name=":9" />
|}
*{{double dagger}} – debut novel

===Wins by language===
{| class="wikitable"
|-
|English || 19
|}
`;

test("parseDublinLiteraryAwardRecords keeps English titles, translators, and original languages", () => {
  const records = parseDublinLiteraryAwardRecords(prize, category, fixture);
  assert.equal(records.length, 5);

  const winner1997 = records.find((record) => record.year === 1997 && record.status === "winner");
  assert.deepEqual(winner1997 && {
    title: winner1997.title,
    authors: winner1997.authors,
    translators: winner1997.translators,
    originalLanguage: winner1997.originalLanguage,
    englishEdition: winner1997.englishEdition,
    notes: winner1997.notes,
  }, {
    title: "A Heart So White",
    authors: ["Javier Marías"],
    translators: ["Margaret Jull Costa"],
    originalLanguage: "es",
    englishEdition: { status: "confirmed", title: "A Heart So White" },
    notes: "Original title: Corazón tan blanco",
  });

  const vietnamese = records.find((record) => record.title === "Novel Without a Name");
  assert.deepEqual(vietnamese?.translators, ["Huy Duong Phan", "Nina McPherson"]);
  assert.equal(vietnamese?.originalLanguage, "vi");

  const english = records.find((record) => record.title === "Reservation Blues");
  assert.equal(english?.originalLanguage, undefined);
  assert.equal(english?.translators, undefined);
  assert.equal(english?.englishEdition, undefined);
});

test("parseDublinLiteraryAwardRecords handles rows without translator and language cells", () => {
  const records = parseDublinLiteraryAwardRecords(prize, category, fixture);
  const milkman = records.find((record) => record.title === "Milkman");
  assert.equal(milkman?.status, "winner");
  assert.equal(milkman?.year, 2020);
  assert.equal(milkman?.originalLanguage, undefined);
  const friend = records.find((record) => record.year === 2020 && record.status === "shortlist");
  assert.equal(friend?.title, "The Friend");
  assert.ok(records.every((record) => !/[{}[\]<>|‡]|''/.test(`${record.title} ${record.authors.join(" ")}`)));
});

test("parseDublinLiteraryAwardRecords rejects a translated-looking row with no language", () => {
  const broken = fixture.replace("|''[[Milkman (novel)|Milkman]]''", "|''[[Milkman (novel)|Milkman]]''<br><small>''Original''</small>");
  assert.throws(() => parseDublinLiteraryAwardRecords(prize, category, broken), /looks translated/);
});
