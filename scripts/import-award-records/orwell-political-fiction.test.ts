import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseOrwellPoliticalFictionRecords } from "./orwell-political-fiction";

const prize: PrizeRegistryEntry = {
  id: "orwell-prize",
  name: "Orwell Prize",
  organization: "The Orwell Foundation",
  geography: "United Kingdom / International",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "orwell-political-fiction",
  name: "Political Fiction",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/Orwell_Prize",
  sourceLabel: "Wikipedia: Orwell Prize",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const fixture = `
==Winners and shortlists==

===The Orwell Prize for Political Fiction (2019–present)===
{| class="wikitable sortable mw-collapsible"
! scope="col" width="5%" | Year
! scope="col" width="30%" | Author
! scope="col" width="50%" | Title
! scope="col" width="10%" | Result
! scope="col" width="5%" | {{Abbreviation|Ref.|References}}
|- style="background:#cddeff"
! rowspan="4" |2020
|{{Sortname|last=Whitehead|first=Colson}}
|''{{sortname|The Nickel Boys||sort=Nickel Boys, The}}''
|Winner
|<ref name="a">{{Cite web |title=Clanchy, Whitehead win 2020 Orwell Prize}}</ref>
|-
|{{Sortname|last=Lanchester|first=John}}
|{{Sort|Wall, The|''[[The Wall (Lanchester novel)|The Wall]]''}}
| rowspan="3" |Shortlist
| rowspan="2" |<ref name="b">{{Cite web |title=Awards: Orwell Shortlists}}</ref>
|-
|{{Sortname|last=Locke|first=Attica}}
|''Heaven, My Home''
|-
|{{Sortname|Natasha|Brown|link=Natasha Brown (author)}}
|''Assembly''
|<ref name="b" />
|}

===The Orwell Prize for Political Writing (2019–present)===
{| class="wikitable sortable mw-collapsible"
! scope="col" | Year
! scope="col" | Author
! scope="col" | Title
! scope="col" | Result
|-
! rowspan="1" |2020
|{{Sortname|last=Clanchy|first=Kate}}
|''Some Kids I Taught and What They Taught Me''
|Winner
|}
`;

test("parseOrwellPoliticalFictionRecords reads only the Political Fiction table", () => {
  const records = parseOrwellPoliticalFictionRecords(prize, category, fixture);
  assert.deepEqual(
    records.map((r) => [r.year, r.status, r.title, r.authors.join("; "), r.bookType]),
    [
      [2020, "winner", "The Nickel Boys", "Colson Whitehead", "fiction"],
      [2020, "shortlist", "Assembly", "Natasha Brown", "fiction"],
      [2020, "shortlist", "Heaven, My Home", "Attica Locke", "fiction"],
      [2020, "shortlist", "The Wall", "John Lanchester", "fiction"],
    ],
  );
});
