import assert from "node:assert/strict";
import test from "node:test";
import { cleanFictionTopics, fictionClassificationText, fictionReaderProfile, NONFICTION_ONLY_TOPICS, themesAndSettings, type FictionTopic } from "./classify-fiction";

test("fiction topics keep allowed names in order, without repeats, at most four", () => {
  const allowed = new Set(["World War II", "Holocaust", "Family, Childhood & Adoption", "Europe & Russia", "Migration & Diaspora"]);
  assert.deepEqual(
    cleanFictionTopics(["Holocaust", "Political Biography", "Holocaust", "World War II", "Europe & Russia", "Migration & Diaspora", "Family, Childhood & Adoption"], allowed),
    ["Holocaust", "World War II", "Europe & Russia", "Migration & Diaspora"],
  );
  assert.equal(NONFICTION_ONLY_TOPICS.has("Memoir & Personal History"), true);
  assert.equal(NONFICTION_ONLY_TOPICS.has("Slavery & Emancipation"), false);
});

test("fiction classification input uses the summary and labels the genre", () => {
  const text = fictionClassificationText({
    title: "Beloved",
    authors: [{ id: "person-toni-morrison", name: "Toni Morrison" }],
    publicationYear: 1987,
    primarySubject: "Literary Fiction",
    summary: "A formerly enslaved woman in Ohio is haunted by the daughter she lost.",
  } as Parameters<typeof fictionClassificationText>[0]);
  assert.match(text, /Genre: Literary Fiction/);
  assert.match(text, /Summary: A formerly enslaved woman/);
});

test("fiction reader profiles keep known traits once and never read as scholarly", () => {
  const profile = fictionReaderProfile({
    audience: "broad",
    traits: [
      { id: "humorous", strength: "strong" },
      { id: "humorous", strength: "present" },
      { id: "scholarly", strength: "strong" },
      { id: "accessible", strength: "present" },
    ],
  });
  assert.deepEqual(profile.traits.map((trait) => [trait.id, trait.score]), [["humorous", 0.85], ["accessible", 0.5]]);
  assert.equal(profile.readerLevel, "popular");
  assert.equal(profile.scholarlyScore, 0);
  assert.equal(profile.accessibilityScore, 0.5);
  assert.equal(fictionReaderProfile({ audience: "literary", traits: [] }).readerLevel, "crossover");
});

test("fiction themes come before settings and periods, each capped and limited to its own list", () => {
  const topics: FictionTopic[] = [
    ...["Grief & Loss", "Families & Generations", "Love & Marriage", "Friendship"].map((name) => ({ name, kind: "theme" as const, description: "" })),
    ...["Set in Ireland", "Set in Britain", "Set in Canada"].map((name) => ({ name, kind: "setting" as const, description: "" })),
    ...["First World War", "Second World War & the Holocaust"].map((name) => ({ name, kind: "period" as const, description: "" })),
  ];
  assert.deepEqual(
    themesAndSettings({
      themes: ["Grief & Loss", "Set in Ireland", "Friendship", "Grief & Loss", "Love & Marriage", "Families & Generations"],
      settings: ["Set in Ireland", "Friendship", "First World War", "Set in Britain", "Set in Canada"],
      periods: ["Set in Canada", "First World War", "Second World War & the Holocaust"],
    }, topics),
    ["Grief & Loss", "Friendship", "Love & Marriage", "Set in Ireland", "Set in Britain", "First World War"],
  );
});
