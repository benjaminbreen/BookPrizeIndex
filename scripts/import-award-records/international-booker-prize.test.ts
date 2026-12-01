import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseInternationalBookerRecords } from "./international-booker-prize";

const prize: PrizeRegistryEntry = {
  id: "international-booker-prize",
  name: "International Booker Prize",
  awardType: "major_award",
  scope: "general",
  bookType: "fiction",
  organization: "Booker Prize Foundation",
  geography: "United Kingdom / International",
  officialUrl: "https://thebookerprizes.com/the-international-booker-prize",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "international-booker-prize",
  name: "International Booker Prize",
  bookType: "fiction",
  awardType: "major_award",
  officialUrl: "https://thebookerprizes.com/the-international-booker-prize",
  sourceUrl: "https://en.wikipedia.org/wiki/International_Booker_Prize",
  sourceLabel: "Wikipedia: International Booker Prize",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

test("parseInternationalBookerRecords skips pre-2016 body-of-work years and extracts English titles, language codes, translators, and publishers", () => {
  const fixture = `
==Nominations 2005–2015==
===2005===
{| class="wikitable"
!Author
|-
|[[Ismail Kadare]]
|}

==Nominations 2016–present==
===2016===
{|class="sortable wikitable" width=%100
!Award
!Author
!Country
!Language
!Translator
!Title
!Publisher
!Judges
|-
|style="background:#FAEB86; color:black" |Winner
|style="background:#FAEB86; color:black" |[[Han Kang]]
|style="background:#FAEB86; color:black" |{{Flag|South Korea}}
|style="background:#FAEB86; color:black" |[[Korean language|Korean]]
|style="background:#FAEB86; color:black" |[[Deborah Smith (translator)|Deborah Smith]]
|style="background:#FAEB86; color:black" |''[[The Vegetarian]]''<br>''{{small|채식주의자}}''
|style="background:#FAEB86; color:black" |Portobello Books
|rowspan=3 |*Boyd Tonkin
|-
|rowspan=1 |Shortlist
|[[Elena Ferrante]]
|{{Flag|Italy}}
|Italian
|[[Ann Goldstein]]
|''[[The Story of the Lost Child]]''<br>''{{small|Storia della bambina perduta}}''
|Europa Editions
|-
|rowspan=1 |Longlist
|{{ill|Ibtisam Azem|ar|ابتسام عازم}}
|{{Flag|Palestine}}
|Arabic
|[[Sinan Antoon]]
|''{{ill|Undiscovered (novel)|lt=Undiscovered|es|Huaco retrato}}''<br>''{{small|Huaco retrato}}''
|MacLehose Press
|}
`;

  const records = parseInternationalBookerRecords(prize, category, fixture);
  assert.equal(records.length, 3);
  assert.deepEqual(
    records.map((r) => ({
      year: r.year,
      status: r.status,
      title: r.title,
      authors: r.authors,
      publisher: r.publisher,
      translators: r.translators,
      originalLanguage: r.originalLanguage,
      englishEditionStatus: r.englishEdition?.status,
    })),
    [
      {
        year: 2016,
        status: "winner",
        title: "The Vegetarian",
        authors: ["Han Kang"],
        publisher: "Portobello Books",
        translators: ["Deborah Smith"],
        originalLanguage: "ko",
        englishEditionStatus: "confirmed",
      },
      {
        year: 2016,
        status: "shortlist",
        title: "The Story of the Lost Child",
        authors: ["Elena Ferrante"],
        publisher: "Europa Editions",
        translators: ["Ann Goldstein"],
        originalLanguage: "it",
        englishEditionStatus: "confirmed",
      },
      {
        year: 2016,
        status: "longlist",
        title: "Undiscovered",
        authors: ["Ibtisam Azem"],
        publisher: "MacLehose Press",
        translators: ["Sinan Antoon"],
        originalLanguage: "ar",
        englishEditionStatus: "confirmed",
      },
    ],
  );
});

function singleRowFixture(language: string) {
  return `
==Nominations 2016–present==
===2020===
{|class="sortable wikitable"
!Award
!Author
!Country
!Language
!Translator
!Title
!Publisher
|-
|Shortlist
|[[Example Author]]
|{{Flag|Spain}}
|${language}
|[[First Translator]] and [[Second Translator]]
|''Example Novel''
|Example Press
|}
`;
}

test("International Booker rows naming two languages or two translators keep the first language and both translators", () => {
  const [record] = parseInternationalBookerRecords(prize, category, singleRowFixture("Spanish and Catalan"));
  assert.equal(record.originalLanguage, "es");
  assert.deepEqual(record.translators, ["First Translator", "Second Translator"]);
});

test("International Booker parsing fails loudly on a language with no ISO mapping", () => {
  assert.throws(
    () => parseInternationalBookerRecords(prize, category, singleRowFixture("Klingon")),
    /Unmapped language "Klingon"/,
  );
});
