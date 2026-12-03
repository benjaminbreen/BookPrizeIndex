import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseShirleyJacksonAwardRecords, sortAsSortname } from "./shirley-jackson-award";

const prize: PrizeRegistryEntry = {
  id: "shirley-jackson-award",
  name: "Shirley Jackson Award",
  awardType: "award",
  scope: "general",
  bookType: "fiction",
  organization: "Shirley Jackson Award, Inc.",
  geography: "United States / International",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "shirley-jackson-award-novel",
  name: "Novel",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/Shirley_Jackson_Award_for_Best_Novel",
  sourceLabel: "Wikipedia: Shirley Jackson Award for Best Novel",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const fixture = `
==Winners and Finalists==

<span style="margin:0px;"><span style="background-color:lightyellow;">&nbsp;*&nbsp;</span>&nbsp;Winners</span>

{| class="wikitable sortable"
|-
! Year !! Author !! Novel !! Publisher !! Ref.
|- style="background:lightyellow;"
! rowspan=3 | [[2007 in literature|2007]]
| {{sortname|Elizabeth|Hand}}*
| ''[[Generation Loss (novel)|Generation Loss]]''
| [[Small Beer Press]]
| <ref name=jackson2007>{{Cite web |title=2007 Shirley Jackson Awards Winners}}</ref>
|-
| {{sortname|Mike|Mignola}}<br>{{sortname|Christopher|Golden}}
| ''[[Baltimore, or, The Steadfast Tin Soldier and the Vampire|Baltimore]]''
| [[Bantam Spectra]]
| <ref name=jackson2007/>
|-
| {{sortname|Dan|Simmons}}
| {{sort|Terror|''[[The Terror (novel)|The Terror]]''}}
| [[Little, Brown and Company]]
| <ref name=jackson2007/>
|- style="background:lightyellow;"
! rowspan=3 | [[2017 in literature|2017]]
| {{sort|Pyun|[[Pyun Hye-young]]}}*
| ''[[The Hole (Pyun novel)|The Hole]]''
| [[Arcade Publishing]]
| <ref name=jackson2017/>
|-
| {{sort|Kevin|Wilson|dab=writer}}
| ''Nothing to See Here''
| [[Ecco Press]]
| <ref name=jackson2017/>
|-
| {{sortname|Andrew|Pyper}}
| {{sort|Demonologist|''The Demonologist''}}
| [[Orion Publishing Group|Orion]]; [[Simon & Schuster]]
| <ref name=jackson2017/>
|- style="background:lightyellow;"
! rowspan=3 | [[2022 in literature|2022]]
| {{sortname|Gabino|Iglesias}}*
| {{sort|Devil Takes You Home|''[[The Devil Takes You Home]]''}}
| [[Mulholland Books]]
| <ref name=jackson2022>{{Cite web |title=2022 Shirley Jackson Awards Winners}}</ref>
|- style="background:lightyellow;"
| {{sortname|Sophie|White}}*
| ''Where I End''
| Tramp
| <ref name=jackson2022/>
|-
| {{sortname|Paul|Gandersman|nolink=1}}<br>{{sortname|Peter|Hall|nolink=1}}
| {{sort|Dead Friends Society|''The Dead Friends Society''}}
| Encyclopocalypse
| <ref name=jackson2022/>
|}

==References==
{{reflist}}
`;

test("parseShirleyJacksonAwardRecords reads asterisked winners, finalists, ties and multi-author rows", () => {
  const records = parseShirleyJacksonAwardRecords(prize, category, fixture);
  assert.deepEqual(
    records.map((record) => [record.year, record.status, record.title, record.authors.join("; "), record.publisher]),
    [
      [2022, "co_winner", "The Devil Takes You Home", "Gabino Iglesias", "Mulholland Books"],
      [2022, "co_winner", "Where I End", "Sophie White", "Tramp"],
      [2022, "finalist", "The Dead Friends Society", "Paul Gandersman; Peter Hall", "Encyclopocalypse"],
      [2017, "winner", "The Hole", "Pyun Hye-young", "Arcade Publishing"],
      [2017, "finalist", "Nothing to See Here", "Kevin Wilson", "Ecco Press"],
      [2017, "finalist", "The Demonologist", "Andrew Pyper", "Orion; Simon & Schuster"],
      [2007, "winner", "Generation Loss", "Elizabeth Hand", "Small Beer Press"],
      [2007, "finalist", "Baltimore", "Mike Mignola; Christopher Golden", "Bantam Spectra"],
      [2007, "finalist", "The Terror", "Dan Simmons", "Little, Brown and Company"],
    ],
  );
  for (const record of records) {
    assert.equal(record.bookType, "fiction");
    assert.equal(record.categoryId, "shirley-jackson-award-novel");
    assert.doesNotMatch(`${record.title} ${record.authors.join(" ")} ${record.publisher ?? ""}`, /''|\*|\[\[|\{\{|<ref|<br/);
  }
});

test("parseShirleyJacksonAwardRecords refuses a winner asterisk on an unshaded row", () => {
  const broken = fixture.replace("|-\n| {{sortname|Dan|Simmons}}", "|-\n| {{sortname|Dan|Simmons}}*");
  assert.throws(() => parseShirleyJacksonAwardRecords(prize, category, broken), /asterisk and row shading disagree/);
});

test("sortAsSortname only rewrites sort templates that carry sortname parameters", () => {
  assert.equal(sortAsSortname("{{sort|Kevin|Wilson|dab=writer}}"), "{{sortname|Kevin|Wilson}}");
  assert.equal(sortAsSortname("{{sort|Pyun|[[Pyun Hye-young]]}}"), "{{sort|Pyun|[[Pyun Hye-young]]}}");
});
