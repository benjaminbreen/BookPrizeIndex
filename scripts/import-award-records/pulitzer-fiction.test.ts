import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parsePulitzerFictionRecords } from "./pulitzer-fiction";

const samplePrize: PrizeRegistryEntry = {
  id: "pulitzer-prize",
  name: "Pulitzer Prize",
  awardType: "major_award",
  scope: "general",
  organization: "The Pulitzer Prizes / Columbia University",
  geography: "United States",
  categories: [],
};

const sampleCategory: PrizeCategoryRegistryEntry = {
  id: "pulitzer-fiction",
  name: "Fiction",
  bookType: "fiction",
  sourceUrl: "https://en.wikipedia.org/wiki/Pulitzer_Prize_for_Fiction",
  sourceLabel: "Wikipedia: Pulitzer Prize for Fiction",
  sourceConfidence: "secondary",
  importStrategy: "mediawiki-wikitable",
};

test("Pulitzer Fiction parser handles winners, co-winners, finalists, no-award years, and nested efn templates", () => {
  const fixture = `
{| class="wikitable sortable"
!Year
!Author
!Work
!Genre(s)
|-
! scope="row"|'''[[1919 in literature|1920]]'''
|colspan=3|''No award''
|- style="background:#fff7c9"
! rowspan="3" scope="row"|[[1980 in literature|1981]]
|[[John Kennedy Toole]]
|'''''[[A Confederacy of Dunces]]''''' (posthumously)
|Novel
|-
|[[Frederick Buechner]]
|''[[Godric (novel)|Godric]]''
|
|-
|[[William Maxwell]]
|''[[So Long, See You Tomorrow]]''
|
|- style="background:#fff7c9"
! rowspan="2" scope="row"|[[2022 in literature|2023]]
|[[Barbara Kingsolver]]
|'''''[[Demon Copperhead]]'''''{{efn|group=notes|"Citation."<ref>{{cite web|url=https://pulitzer.org/2023|title=2023}}</ref>}}
|Novel
|- style="background:#fff7c9"
|[[Hernan Diaz (writer)|Hernan Diaz]]
|'''''[[Trust (novel)|Trust]]'''''
|Novel
|}
`;

  const records = parsePulitzerFictionRecords(samplePrize, sampleCategory, fixture);
  assert.equal(records.length, 5);
  assert.equal(records.every((r) => r.bookType === "fiction"), true);

  const dunces = records.find((r) => r.title === "A Confederacy of Dunces");
  assert.equal(dunces?.status, "winner");
  assert.equal(dunces?.year, 1981);

  const godric = records.find((r) => r.title === "Godric");
  assert.equal(godric?.status, "finalist");

  const demon = records.find((r) => r.title === "Demon Copperhead");
  assert.equal(demon?.status, "co_winner");
  assert.equal(demon?.year, 2023);

  const trust = records.find((r) => r.title === "Trust");
  assert.equal(trust?.status, "co_winner");
});
