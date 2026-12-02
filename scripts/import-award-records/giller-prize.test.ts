import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseGillerPrizeRecords } from "./giller-prize";

const prize: PrizeRegistryEntry = {
  id: "giller-prize",
  name: "Giller Prize",
  awardType: "major_award",
  scope: "general",
  bookType: "fiction",
  organization: "Giller Prize Foundation",
  geography: "Canada",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "giller-prize-fiction",
  name: "Fiction",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/Giller_Prize",
  sourceLabel: "Wikipedia: Giller Prize",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

const fixture = `
==Nominees and winners==
===2000s===
{| class="wikitable" width="100%"
!Year
!width=20%|Jury
!width=30%|Author
!width=30%|Book
!width=10%|Result
!width=2%|Ref.
|-style="background:#FAEB86"
! rowspan="3" |2000
! rowspan="3" | [[Juror One]]<br>[[Juror Two]]
| '''[[Michael Ondaatje]]'''
| '''''[[Anil's Ghost]]'''''
| rowspan="2" | '''Winner'''
| rowspan="2" | <ref>cite</ref>
|-style="background:#FAEB86"
| '''[[David Adams Richards]]'''
| '''''[[Mercy Among the Children]]'''''
|-
|-
| [[Eden Robinson]]
| ''[[Monkey Beach]]''
| Shortlist
| <ref>cite</ref>
|}
===2020s===
{| class="wikitable" width="100%"
!Year
!width=20%|Jury
!width=30%|Author
!width=30%|Book
!width=10%|Result
!width=2%|Ref.
|-
! rowspan="4" | 2022
! rowspan="4" | [[Kaie Kellough]]<br>[[Katie Kitamura]]
|- style="background:#FAEB86"
| '''[[Suzette Mayr]]'''
| '''''[[The Sleeping Car Porter]]'''''
| '''Winner'''
| <ref>{{cite news|title=a | url=https://example.org}}</ref>
|-
| [[Kim Fu]]
| ''Lesser Known Monsters of the 21st Century''
| rowspan=1 | Shortlist
| rowspan=1 | <ref>cite</ref>
|-
| [[Billy-Ray Belcourt]]
| ''A Minor Chorus''
| Longlist
| <ref>cite</ref>
|}
`;

test("Giller parser carries spanned year and result cells and records co-winners, shortlists, and longlists", () => {
  const records = parseGillerPrizeRecords(prize, category, fixture);
  assert.deepEqual(
    records.map((record) => [record.year, record.status, record.title, record.authors.join("; ")]),
    [
      [2022, "winner", "The Sleeping Car Porter", "Suzette Mayr"],
      [2022, "shortlist", "Lesser Known Monsters of the 21st Century", "Kim Fu"],
      [2022, "longlist", "A Minor Chorus", "Billy-Ray Belcourt"],
      [2000, "co_winner", "Anil's Ghost", "Michael Ondaatje"],
      [2000, "co_winner", "Mercy Among the Children", "David Adams Richards"],
      [2000, "shortlist", "Monkey Beach", "Eden Robinson"],
    ],
  );
});
