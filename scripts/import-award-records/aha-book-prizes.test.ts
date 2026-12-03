import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import { parseAhaPastRecipients, parseRecipients } from "./aha-book-prizes";

const category = (id: string): PrizeCategoryRegistryEntry => ({
  id,
  name: id,
  officialUrl: "https://www.historians.org/award-grant/test/",
  sourceUrl: "https://web.archive.org/web/20260101000000id_/https://www.historians.org/award-grant/test/",
  sourceLabel: "Test source",
  sourceConfidence: "official",
  importStrategy: "archived-official-html",
});

const prize: PrizeRegistryEntry = {
  id: "aha-book-prizes",
  name: "American Historical Association Book Prizes",
  organization: "American Historical Association",
  geography: "United States",
  categories: [],
};

const page = (rows: string) => `<h2>Past Recipients</h2>\n${rows}\n<h2>Join the AHA</h2><p><strong>2099</strong><br /><strong>Ignored</strong>, <em>Not a recipient</em></p>`;

test("reads a single winner with a publisher", () => {
  const rows = parseRecipients(page(`<p><strong>1925</strong><br />
<strong>Frederick Rodkey</strong>,&nbsp;<em>The Turko-Egyptian Question, 1832-41 (Univ. of Illinois Press)</em></p>`));
  assert.deepEqual(rows, [
    { year: 1925, title: "The Turko-Egyptian Question, 1832-41", authors: ["Frederick Rodkey"], publisher: "Univ. of Illinois Press" },
  ]);
});

test("splits co-winners that share one paragraph", () => {
  const rows = parseRecipients(page(`<p><strong>1922</strong><br />
<strong>Mary Maguire</strong>,&nbsp;<em>History of the Oath Ex Officio in England<br />
</em><strong>John McNeill</strong>,&nbsp;<em>The Celtic Penitentials (Champion)</em></p>`));
  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => [row.authors, row.title, row.publisher]), [
    [["Mary Maguire"], "History of the Oath Ex Officio in England", undefined],
    [["John McNeill"], "The Celtic Penitentials", "Champion"],
  ]);
});

test("reads linked years, joint authors, and a separate publisher span", () => {
  const rows = parseRecipients(page(`<p><a href="https://www.historians.org/x"><strong>2012</strong></a><br />
<strong>Rebecca Scott </strong>and <strong>Jean Hebrard, </strong><em>Freedom Papers: An Atlantic Odyssey</em> <em>(Harvard Univ. Press)</em></p>`));
  assert.deepEqual(rows, [
    { year: 2012, title: "Freedom Papers: An Atlantic Odyssey", authors: ["Rebecca Scott", "Jean Hebrard"], publisher: "Harvard Univ. Press" },
  ]);
});

test("reads pages that put the year and first author in one bold run", () => {
  const rows = parseRecipients(page(`<p><strong>1930<br /> L.W. Labaree</strong>, <em>Royal Government in America</em> <em>(Yale Univ. Press)</em></p>`));
  assert.deepEqual(rows, [{ year: 1930, title: "Royal Government in America", authors: ["L.W. Labaree"], publisher: "Yale Univ. Press" }]);
});

test("tolerates a missing closing parenthesis and a trailing period", () => {
  const rows = parseRecipients(page(`<p><strong>2003</strong><br /><strong>Michael Willrich</strong>, <em>City of Courts. (Cambridge Univ. Press</em></p>`));
  assert.equal(rows[0].title, "City of Courts");
  assert.equal(rows[0].publisher, "Cambridge Univ. Press");
});

test("applies documented source corrections", () => {
  const records = parseAhaPastRecipients(prize, category("aha-justin-winsor"), page(`<p><strong>1904<br /> William R. Manning</strong>, <em>The Nootka Sound Contorversy</em></p>`));
  assert.equal(records[0].title, "The Nootka Sound Controversy");
  assert.equal(records[0].status, "winner");
  assert.equal(records[0].sourceUrl, category("aha-justin-winsor").sourceUrl);
});

test("throws when the Past Recipients heading is missing", () => {
  assert.throws(() => parseRecipients("<p>No list here</p>"), /Past Recipients/);
});
