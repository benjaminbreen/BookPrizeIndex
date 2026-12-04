import assert from "node:assert/strict";
import test from "node:test";
import type { Award, AwardAppearance } from "../../lib/types";
import { bookHeadline, headlineAwardLabel } from "./browse-data";

function award(id: string, name: string, overrides: Partial<Award> = {}): Award {
  return { id, slug: id, name, awardType: "major_award", ...overrides } as Award;
}

function appearance(awardId: string, status: AwardAppearance["status"], year: number): AwardAppearance {
  return { id: `${awardId}-${year}`, bookId: "book-test", awardId, status, year } as AwardAppearance;
}

test("headlineAwardLabel drops the category after a colon or dash", () => {
  assert.equal(headlineAwardLabel(award("a", "Booker Prize: Fiction")), "Booker Prize");
  assert.equal(headlineAwardLabel(award("b", "August Prize — Swedish Nonfiction Book of the Year")), "August Prize");
  assert.equal(headlineAwardLabel(award("c", "Pulitzer Prize in Fiction")), "Pulitzer Prize in Fiction");
});

test("bookHeadline prefers wins, then major prizes, then general prizes, then the earliest year", () => {
  const awards = new Map([
    ["booker", award("booker", "Booker Prize: Fiction")],
    ["minor", award("minor", "Small Prize", { awardType: "award" })],
    ["subject", award("subject", "History Prize", { scope: "subject" })],
    ["pulitzer", award("pulitzer", "Pulitzer Prize in Fiction")],
  ]);
  const programs = new Map();

  assert.deepEqual(
    bookHeadline([appearance("booker", "shortlist", 2019), appearance("minor", "winner", 2020)], awards, programs),
    { label: "Small Prize", status: "winner", year: 2020 },
  );
  assert.deepEqual(
    bookHeadline([appearance("minor", "winner", 2018), appearance("booker", "winner", 2019)], awards, programs),
    { label: "Booker Prize", status: "winner", year: 2019 },
  );
  assert.deepEqual(
    bookHeadline([appearance("subject", "winner", 2017), appearance("pulitzer", "winner", 2018)], awards, programs),
    { label: "Pulitzer Prize in Fiction", status: "winner", year: 2018 },
  );
  assert.deepEqual(
    bookHeadline([appearance("pulitzer", "winner", 2021), appearance("booker", "winner", 2020)], awards, programs),
    { label: "Booker Prize", status: "winner", year: 2020 },
  );
  assert.equal(bookHeadline([], awards, programs), undefined);
});

test("bookHeadline lets a flagship prize lead over an earlier major win", () => {
  const awards = new Map([
    ["kirkus", award("kirkus", "Kirkus Prize: Fiction", { programId: "kirkus-prize" })],
    ["pulitzer", award("pulitzer", "Pulitzer Prize in Fiction", { programId: "pulitzer-prize" })],
    ["nba", award("nba", "National Book Award for Fiction", { programId: "national-book-awards" })],
  ]);
  assert.deepEqual(
    bookHeadline([appearance("kirkus", "winner", 2024), appearance("nba", "winner", 2024), appearance("pulitzer", "winner", 2025)], awards, new Map()),
    { label: "Pulitzer Prize in Fiction", status: "winner", year: 2025 },
  );
});

test("bookHeadline does not lead with a National Book Award paperback category", () => {
  const awards = new Map([
    ["nba-pb", award("nba-pb", "National Book Award for Autobiography and Biography Paperback", { programId: "national-book-awards" })],
    ["nbcc", award("nbcc", "National Book Critics Circle Award for Nonfiction", { programId: "national-book-critics-circle-awards" })],
    ["minor", award("minor", "Small Prize", { awardType: "award" })],
  ]);
  assert.deepEqual(
    bookHeadline([appearance("nba-pb", "winner", 1982), appearance("nbcc", "winner", 1980)], awards, new Map()),
    { label: "National Book Critics Circle Award for Nonfiction", status: "winner", year: 1980 },
  );
  // With no other major win, the paperback award still leads over a minor prize.
  assert.equal(bookHeadline([appearance("minor", "winner", 1981), appearance("nba-pb", "winner", 1982)], awards, new Map())?.year, 1982);
});
