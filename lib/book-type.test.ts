import assert from "node:assert/strict";
import test from "node:test";
import {
  bookTypeLabel,
  effectiveBookType,
  effectiveBookTypes,
  fallbackSubjectForBookType,
  matchesBookTypeFilter,
  normalizeBookType,
  normalizeBookTypeFilter,
} from "@/lib/book-type";

test("absent bookType defaults safely to nonfiction for V1 compatibility", () => {
  assert.equal(effectiveBookType(undefined), "nonfiction");
  assert.deepEqual(effectiveBookTypes({}), ["nonfiction"]);
  assert.equal(matchesBookTypeFilter({}, "nonfiction"), true);
  assert.equal(matchesBookTypeFilter({}, "fiction"), false);
  assert.equal(matchesBookTypeFilter({}, "all"), true);
});

test("normalizeBookType and normalizeBookTypeFilter handle common variants", () => {
  assert.equal(normalizeBookType("Non-Fiction"), "nonfiction");
  assert.equal(normalizeBookType("fiction"), "fiction");
  assert.equal(normalizeBookType("young-adult"), "young_people");
  assert.equal(normalizeBookType("unknown"), undefined);
  assert.equal(normalizeBookTypeFilter("fiction"), "fiction");
  assert.equal(normalizeBookTypeFilter("mixed"), "all");
  assert.equal(normalizeBookTypeFilter(undefined), "all");
  assert.equal(bookTypeLabel("young_people"), "Young People's");
});

test("matchesBookTypeFilter supports crossover books and mixed awards", () => {
  const crossover = { bookType: "fiction" as const, bookTypes: ["fiction" as const, "nonfiction" as const] };
  assert.equal(matchesBookTypeFilter(crossover, "fiction"), true);
  assert.equal(matchesBookTypeFilter(crossover, "nonfiction"), true);
  assert.equal(matchesBookTypeFilter(crossover, "poetry"), false);

  const mixedAward = { bookType: "mixed" as const };
  assert.equal(matchesBookTypeFilter(mixedAward, "fiction"), true);
  assert.equal(matchesBookTypeFilter(mixedAward, "nonfiction"), true);
  assert.equal(matchesBookTypeFilter(mixedAward, "poetry"), false);
});

test("fallbackSubjectForBookType selects medium-appropriate fallbacks", () => {
  assert.equal(fallbackSubjectForBookType(undefined), "General Nonfiction");
  assert.equal(fallbackSubjectForBookType("nonfiction"), "General Nonfiction");
  assert.equal(fallbackSubjectForBookType("fiction"), "General Fiction");
  assert.equal(fallbackSubjectForBookType("poetry"), "Poetry");
  assert.equal(fallbackSubjectForBookType("drama"), "Drama");
  assert.equal(fallbackSubjectForBookType("young_people"), "Young People's Literature");
});
