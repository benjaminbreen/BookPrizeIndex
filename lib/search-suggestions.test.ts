import assert from "node:assert/strict";
import test from "node:test";
import { subjectsMatchingQuery } from "./search-suggestions";

const subjects = [
  { label: "Gardening & Nature" },
  { label: "Military History" },
  { label: "Speculative Fiction" },
  { label: "Science & Technology" },
];

test("subject suggestions match word stems from the query", () => {
  assert.deepEqual(subjectsMatchingQuery("books about gardens", subjects).map((s) => s.label), ["Gardening & Nature"]);
  assert.deepEqual(subjectsMatchingQuery("militaries of rome", subjects).map((s) => s.label), ["Military History"]);
  assert.deepEqual(subjectsMatchingQuery("speculative stories", subjects).map((s) => s.label), ["Speculative Fiction"]);
});

test("short words and empty queries suggest nothing", () => {
  assert.deepEqual(subjectsMatchingQuery("a an the of", subjects), []);
  assert.deepEqual(subjectsMatchingQuery("", subjects), []);
});
