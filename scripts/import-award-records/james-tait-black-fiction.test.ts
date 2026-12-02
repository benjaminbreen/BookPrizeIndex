import assert from "node:assert/strict";
import test from "node:test";
import type { PrizeCategoryRegistryEntry, PrizeRegistryEntry } from "../../lib/award-records";
import {
  buildJamesTaitBlackFictionRecords,
  LATEST_WINNER,
  lowercaseMinorTitleWords,
  parseJamesTaitBlackFictionShortlists,
  parseJamesTaitBlackFictionWinners,
  SHORTLIST_SOURCE_URL,
} from "./james-tait-black-fiction";

const prize: PrizeRegistryEntry = {
  id: "james-tait-black-prizes",
  name: "James Tait Black Prizes",
  organization: "University of Edinburgh",
  geography: "United Kingdom / International",
  categories: [],
};

const category: PrizeCategoryRegistryEntry = {
  id: "james-tait-black-fiction",
  name: "Fiction",
  bookType: "fiction",
  sourceUrl: "https://james-tait-black.ed.ac.uk/winners/fiction",
  sourceLabel: "University of Edinburgh James Tait Black fiction winners archive",
  sourceConfidence: "official",
  importStrategy: "official-html",
};

// Line shapes copied from the official archive, including its inconsistent year endings.
const winnersHtml = `
<ul><li><a href="/about">About the awards</a></li></ul>
<p>Winners of the James Tait Black Prize for Fiction.</p>
<ul>
<li>Lucas Rijneveld, translated by Michele Hutchison - <em>My Heavenly Favourite</em> (Faber) - 2024</li>
<li>Alexis Wright -&nbsp;<em>Praiseworthy</em> (And Other Stories) - (2023 &nbsp; winner)</li>
<li>Eimear McBride -&nbsp;<em>The Lesser Bohemians</em> (Faber and Faber) 2016</li>
<li>Tatjani Soli - <em>The Lotus Eaters</em> (St Martin's Press) - 2010</li>
<li>Joint Award: Graham Swift - <em>Last Orders</em> (Picador Macmillan) and Alice Thompson - <em>Justine</em> (Canongate) - 1996</li>
<li>Joint Award: Christine Brooke-Rose - Such and Aidan Higgins - Langrishe, Go Down - 1966</li>
<li>Arthur Whaley - Monkey By Wu Ch'eng-en - 1942</li>
<li>Robert Graves - I, Claudius and Claudius the God - 1934</li>
</ul>
<ul><li>Terms &amp; conditions</li></ul>
`;

const shortlistHtml = `
<h2 class="s-lib-box-title">Shortlisted titles</h2>
<h4>2024</h4>
<p>All My Precious Madness by Mark Bowles (Galley Beggar Press)</p>
<p><em>My Heavenly Favourite</em> by Lucas Rijneveld, translated by Michele Hutchison (Faber &amp; Faber)</p>
<h4>2023</h4>
<p><em>Praiseworthy</em> by&nbsp;Alex Wright&nbsp;(And Other Stories)</p>
<p><em>Bitter Orange Tree</em> by&nbsp;Jokha Alharthi, translated from the Arabic by Marilyn Booth&nbsp;(Scribner, Simon &amp; Schuster)</p>
<h4>1997</h4>
<p><em>Enduring Love</em><strong> </strong>by IanMcEwan</p>
<hr />
<p>*The availability of early shortlist data for the Prizes is somewhat limited.</p>
`;

test("parseJamesTaitBlackFictionWinners handles year formats, joint awards, translators, and two-book prizes", () => {
  const winners = parseJamesTaitBlackFictionWinners(winnersHtml);
  assert.deepEqual(
    winners.map((w) => [w.year, w.title, w.authors.join("; "), w.translators.join("; "), w.publisher ?? ""]),
    [
      [2024, "My Heavenly Favourite", "Lucas Rijneveld", "Michele Hutchison", "Faber"],
      [2023, "Praiseworthy", "Alexis Wright", "", "And Other Stories"],
      [2016, "The Lesser Bohemians", "Eimear McBride", "", "Faber and Faber"],
      [2010, "The Lotus Eaters", "Tatjana Soli", "", "St Martin's Press"],
      [1996, "Last Orders", "Graham Swift", "", "Picador Macmillan"],
      [1996, "Justine", "Alice Thompson", "", "Canongate"],
      [1966, "Such", "Christine Brooke-Rose", "", ""],
      [1966, "Langrishe, Go Down", "Aidan Higgins", "", ""],
      [1942, "Monkey", "Wu Ch'eng-en", "Arthur Waley", ""],
      [1934, "I, Claudius", "Robert Graves", "", ""],
      [1934, "Claudius the God", "Robert Graves", "", ""],
    ],
  );
});

test("buildJamesTaitBlackFictionRecords merges archive winners, guide shortlists, and the latest announcement", () => {
  const records = buildJamesTaitBlackFictionRecords(
    prize,
    category,
    parseJamesTaitBlackFictionWinners(winnersHtml),
    parseJamesTaitBlackFictionShortlists(shortlistHtml),
    LATEST_WINNER,
  );
  assert.deepEqual(
    records.map((r) => [r.year, r.status, r.title, r.authors.join("; ")]),
    [
      [2025, "winner", "On the Greenwich Line", "Shady Lewis"],
      [2024, "winner", "My Heavenly Favourite", "Lucas Rijneveld"],
      [2024, "shortlist", "All My Precious Madness", "Mark Bowles"],
      [2023, "winner", "Praiseworthy", "Alexis Wright"],
      [2023, "shortlist", "Bitter Orange Tree", "Jokha Alharthi"],
      [2016, "winner", "The Lesser Bohemians", "Eimear McBride"],
      [2010, "winner", "The Lotus Eaters", "Tatjana Soli"],
      [1997, "shortlist", "Enduring Love", "Ian McEwan"],
      [1996, "co_winner", "Justine", "Alice Thompson"],
      [1996, "co_winner", "Last Orders", "Graham Swift"],
      [1966, "co_winner", "Langrishe, Go Down", "Aidan Higgins"],
      [1966, "co_winner", "Such", "Christine Brooke-Rose"],
      [1942, "winner", "Monkey", "Wu Ch'eng-en"],
      [1934, "winner", "Claudius the God", "Robert Graves"],
      [1934, "winner", "I, Claudius", "Robert Graves"],
    ],
  );

  const latest = records.find((r) => r.year === 2025);
  assert.equal(latest?.sourceUrl, LATEST_WINNER.sourceUrl);
  assert.deepEqual(latest?.translators, ["Katharine Halls"]);

  const shortlisted = records.find((r) => r.title === "Bitter Orange Tree");
  assert.equal(shortlisted?.sourceUrl, SHORTLIST_SOURCE_URL);
  assert.deepEqual(shortlisted?.translators, ["Marilyn Booth"]);
  assert.equal(shortlisted?.originalLanguage, "ar");
  assert.equal(shortlisted?.publisher, "Scribner, Simon & Schuster");

  for (const record of records) {
    assert.equal(record.bookType, "fiction");
    assert.equal(record.sourceConfidence, "official");
    assert.doesNotMatch(`${record.title} ${record.authors.join(" ")}`, /[<>&]|translated|\(|Joint Award/);
  }
});

test("archive titles lose title-case function words but keep a leading article", () => {
  assert.equal(lowercaseMinorTitleWords("The Heart Of The Matter"), "The Heart of the Matter");
  assert.equal(lowercaseMinorTitleWords("After Many A Summer Dies The Swan"), "After Many a Summer Dies the Swan");
  assert.equal(lowercaseMinorTitleWords("Monkey: A Folk Novel"), "Monkey: A Folk Novel");
});
