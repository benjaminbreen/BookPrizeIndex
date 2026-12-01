import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseHugoAwardRecords } from "./hugo-award";

const prize: PrizeRegistryEntry = {
  id: "hugo-award",
  name: "Hugo Award",
  awardType: "major_award",
  scope: "subject",
  bookType: "fiction",
  organization: "World Science Fiction Society",
  geography: "International",
  officialUrl: "https://www.thehugoawards.org/",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "hugo-best-novel",
  name: "Best Novel",
  bookType: "fiction",
  awardType: "major_award",
  officialUrl: "https://www.thehugoawards.org/",
  sourceUrl: "https://en.wikipedia.org/wiki/Hugo_Award_for_Best_Novel",
  sourceLabel: "Wikipedia: Hugo Award for Best Novel",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

test("parseHugoAwardRecords merges co-authors, skips translator continuation rows, cleans titles/publishers, and ignores Retro-Hugos", () => {
  const fixture = `
==Winners and finalists==
{| class="wikitable sortable"
|-
! scope="col"|Year
! scope="col"|Author(s)
! scope="col"|Novel
! scope="col"|Publisher
! scope="col"|Ref.
|- style="background:lightyellow;"
!scope="rowgroup" rowspan="2"| [[1954 in literature|1955]]
| {{sortname|Mark|Clifton}}*
|rowspan="2"| ''[[They'd Rather Be Right]]'' (also known as ''The Forever Machine'')
|rowspan="2"| ''[[Analog Science Fiction and Fact|Astounding Science-Fiction]]''
|rowspan="2"| <ref name="Hugo55"/>
|- style="background:lightyellow;"
| {{sortname|Frank|Riley|Frank Riley (author)}}*
|- style="background:lightyellow;"
!scope="rowgroup" rowspan="3"| [[2014 in literature|2015]]{{efn|Nested [[note]] here}}
| {{sortname|Cixin|Liu}} <small>(Chinese)</small>*{{efn|name=translator|Nested [[link]]}}
|rowspan="2"| {{sort|Three-Body Problem|''[[The Three-Body Problem (novel)|The Three-Body Problem]]''}}
|rowspan="2"| Chongqing Press (original)<br>[[Tor Books]] (translation)
|rowspan="2"| <ref name="Hugo15"/>
|- style="background:lightyellow;"
| {{sortname|Ken|Liu}} (translator)*
|-
| {{sortname|Ursula|Vernon}} (as T. Kingfisher) || {{sort|Sorceress Comes to Call|''[[A Sorceress Comes to Call]]''}} || [[Tor Books]]
| <ref name="Hugo15"/>
|}

=== Retro-Hugos ===
{| class="wikitable sortable"
|-
!Year !! Year awarded !! Author(s) !! Novel !! Publisher !! Ref.
|- style="background:lightyellow;"
! [[1938 in literature|1939]] || 2014 || {{sortname|T. H.|White}}* || ''[[The Sword in the Stone]]'' || William Collins || <ref/>
|}
`;

  const records = parseHugoAwardRecords(prize, category, fixture);
  assert.equal(records.length, 3);
  assert.deepEqual(
    records.map((r) => ({ year: r.year, status: r.status, title: r.title, authors: r.authors, publisher: r.publisher })),
    [
      {
        year: 2015,
        status: "winner",
        title: "The Three-Body Problem",
        authors: ["Cixin Liu"],
        publisher: "Tor Books",
      },
      {
        year: 2015,
        status: "finalist",
        title: "A Sorceress Comes to Call",
        authors: ["Ursula Vernon"],
        publisher: "Tor Books",
      },
      {
        year: 1955,
        status: "winner",
        title: "They'd Rather Be Right",
        authors: ["Mark Clifton", "Frank Riley"],
        publisher: "Astounding Science-Fiction",
      },
    ],
  );
});
