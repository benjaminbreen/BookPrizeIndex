import assert from "node:assert/strict";
import test from "node:test";
import { buildCanonicalTitleResolver, distinctPairKey, isFullerTitleFor } from "./title-resolver";

test("isFullerTitleFor merges explicit subtitles and edition continuations", () => {
  assert.equal(isFullerTitleFor("Gilead: A Novel", "Gilead"), true);
  assert.equal(isFullerTitleFor("Angela's Ashes: A Memoir", "Angela's Ashes"), true);
  assert.equal(isFullerTitleFor("The Omnivore’s Dilemma: A Natural History of Four Meals", "The Omnivore's Dilemma"), true);
  assert.equal(isFullerTitleFor("War and Peace: A Novel", "War & Peace"), true);
  assert.equal(isFullerTitleFor("\"A Problem from Hell\": America and the Age of Genocide", "A Problem From Hell"), true);
  assert.equal(isFullerTitleFor("The Creation of the American Republic, 1776-1787", "The Creation of the American Republic"), true);
  assert.equal(isFullerTitleFor("Gulag: A History of the Soviet Camps", "Gulag: A History"), true);
  assert.equal(isFullerTitleFor("The Suspicions of Mr Whicher or the Murder at Road Hill House", "The Suspicions of Mr. Whicher"), true);
});

test("isFullerTitleFor refuses to collapse sequels or distinct titles without a boundary", () => {
  assert.equal(isFullerTitleFor("Dune Messiah", "Dune"), false);
  assert.equal(isFullerTitleFor("Lincoln in the Bardo", "Lincoln"), false);
  assert.equal(isFullerTitleFor("Matisse the Master: A Life of Henri Matisse", "Matisse"), false);
  assert.equal(isFullerTitleFor("Wolf Hall Illustrated", "Wolf Hall"), false);
});

test("buildCanonicalTitleResolver isolates fiction and nonfiction titles by the same author", () => {
  const resolver = buildCanonicalTitleResolver([
    { title: "The Mirror", authors: ["Jane Writer"], bookType: "fiction" },
    { title: "The Mirror: A Critical History", authors: ["Jane Writer"], bookType: "nonfiction" },
    { title: "Gilead", authors: ["Marilynne Robinson"], bookType: "fiction" },
    { title: "Gilead: A Novel", authors: ["Marilynne Robinson"], bookType: "fiction" },
  ]);

  assert.equal(resolver.resolve("The Mirror", ["Jane Writer"], "fiction"), "The Mirror");
  assert.equal(resolver.resolve("The Mirror: A Critical History", ["Jane Writer"], "nonfiction"), "The Mirror: A Critical History");
  assert.equal(resolver.resolve("Gilead", ["Marilynne Robinson"], "fiction"), "Gilead: A Novel");
});

test("buildCanonicalTitleResolver respects explicit book-distinct-pairs entries", () => {
  const distinctPairs = new Set([
    distinctPairKey("book-memoirs-george-f-kennan", "book-memoirs-1950-1963-george-f-kennan"),
  ]);
  const resolver = buildCanonicalTitleResolver(
    [
      { title: "Memoirs", authors: ["George F. Kennan"], bookType: "nonfiction" },
      { title: "Memoirs, 1950–1963", authors: ["George F. Kennan"], bookType: "nonfiction" },
    ],
    { distinctPairs },
  );

  assert.equal(resolver.resolve("Memoirs", ["George F. Kennan"], "nonfiction"), "Memoirs");
  assert.equal(resolver.resolve("Memoirs, 1950–1963", ["George F. Kennan"], "nonfiction"), "Memoirs, 1950–1963");
});
