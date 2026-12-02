import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseEdgarPage } from "./edgar-fact-crime";

const prize: PrizeRegistryEntry = {
  id: "edgar-awards",
  name: "Edgar Awards",
  awardType: "award",
  scope: "subject",
  organization: "Mystery Writers of America",
  geography: "United States",
  categories: [],
};

const novel: PrizeCategoryRegistryEntry = {
  id: "edgar-best-novel",
  name: "Best Novel",
  bookType: "fiction",
  officialUrl: "https://edgarawards.com/category-list-best-novel/",
  sourceUrl: "https://edgarawards.com/category-list-best-novel/",
  sourceLabel: "Edgar Awards official Best Novel database",
  sourceConfidence: "official",
  importStrategy: "official-html-paginated-table",
};

const factCrime: PrizeCategoryRegistryEntry = {
  ...novel,
  id: "edgar-best-fact-crime",
  name: "Best Fact Crime",
  bookType: undefined,
  officialUrl: "https://edgarawards.com/category-list-best-fact-crime/",
  sourceUrl: "https://edgarawards.com/category-list-best-fact-crime/",
};

const page = `<table><tr> <th class="award_year" scope="col">Award Year</th><th class="title" scope="col">Title</th></tr>
<tr> <td class="award_year-field edgar-winner"> 2026 </td> <td class="award_category-field edgar-winner"> Best Novel </td> <td class="title-field edgar-winner"> The Big Empty </td> <td class="authors_name-field edgar-winner"> Robert Crais </td> <td class="publisherproducer-field edgar-winner"> Penguin Random House - G.P. Putnam&#39;s Sons </td> <td class="notes-field edgar-winner"> </td> </tr>
<tr> <td class="award_year-field "> 2026 </td> <td class="award_category-field "> Best Novel </td> <td class="title-field "> Fagin the Thief </td> <td class="authors_name-field "> Allison Epstein </td> <td class="publisherproducer-field "> Penguin Random House - Doubleday </td> <td class="notes-field "> </td> </tr>
</table>`;

test("Edgar parser marks Best Novel rows as fiction and keeps winners and nominees", () => {
  const url = "https://edgarawards.com/category-list-best-novel/?instance=1&listpage=1";
  const records = parseEdgarPage(prize, novel, page, url);
  assert.deepEqual(
    records.map((record) => [record.year, record.status, record.title, record.authors, record.publisher, record.bookType, record.sourceUrl]),
    [
      [2026, "winner", "The Big Empty", ["Robert Crais"], "Penguin Random House - G.P. Putnam's Sons", "fiction", url],
      [2026, "finalist", "Fagin the Thief", ["Allison Epstein"], "Penguin Random House - Doubleday", "fiction", url],
    ],
  );
});

test("Edgar parser leaves bookType off categories that do not set one", () => {
  const records = parseEdgarPage(prize, factCrime, page);
  assert.ok(records.every((record) => !("bookType" in record)));
});
