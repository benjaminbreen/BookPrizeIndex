import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { filterBookCatalogRows, type BookCatalogQuery } from "@/lib/book-catalog-query";
import type { BrowseBookRow, BrowseData } from "@/lib/browse-types";
import { readSemanticBookIndex } from "@/lib/semantic-index-storage";
import { semanticRowMatchesFilters, type SemanticBookIndexRow } from "@/lib/semantic-search";

const root = process.cwd();

function toSemanticFilterRow(book: BrowseBookRow): SemanticBookIndexRow {
  return {
    bookId: book.id,
    slug: book.slug,
    title: book.title,
    author: book.author,
    subjects: book.subjects,
    topics: book.topics,
    awards: [],
    recognitionScore: book.score,
    text: "",
    searchText: book.searchText,
    inputHash: "",
    embedding: [],
    norm: 1,
    filter: {
      awardIds: book.awardIds,
      ...(book.bookType ? { bookType: book.bookType } : {}),
      ...(book.bookTypes?.length ? { bookTypes: book.bookTypes } : {}),
      publisherId: book.publisherId,
      originalLanguage: book.originalLanguage,
      readableInEnglish: book.readableInEnglish,
      recognitionByRegion: {
        all: {
          awardIds: book.recognitionByRegion?.all.awardIds ?? book.awardIds,
          lists: book.recognitionByRegion?.all.lists ?? book.lists,
        },
        us: {
          awardIds: book.recognitionByRegion?.us.awardIds ?? [],
          lists: book.recognitionByRegion?.us.lists ?? 0,
        },
        international: {
          awardIds: book.recognitionByRegion?.international.awardIds ?? [],
          lists: book.recognitionByRegion?.international.lists ?? 0,
        },
      },
      hasIsbn: book.hasIsbn,
      hasPageCount: book.hasPageCount,
      hasCover: book.hasCover,
      hasSummary: book.hasSummary,
      hasPublisher: book.hasPublisher,
    },
  };
}

test("binary semantic vectors load cleanly with expected dimensions", async () => {
  const index = await readSemanticBookIndex(path.join(root, "data/public/book-semantic-index.json"));
  assert.ok(index.books.length > 0);
  assert.equal(index.books[0]?.embedding.length, index.dimensions);
  assert.ok(index.books[0]?.embedding instanceof Float32Array);
  assert.equal(index.vectorProfile, "content-experience");
  assert.equal(index.books[0]?.experienceEmbedding?.length, index.dimensions);
  assert.ok(index.books[0]?.experienceEmbedding instanceof Float32Array);
});

test("semanticRowMatchesFilters mirrors filterBookCatalogRows across all filter dimensions including bookType", async () => {
  const browse = JSON.parse(
    await fs.readFile(path.join(root, "data/public/browse.json"), "utf8"),
  ) as BrowseData;
  const semanticRows = browse.books.map(toSemanticFilterRow);

  const queries: Array<Pick<BookCatalogQuery, "awardIds" | "bookType" | "language" | "metadata" | "publisherId" | "region" | "subject" | "topic">> = [
    ...(["us", "international", "all"] as const).flatMap((region) =>
      (["all", "complete", "missing", "has_cover", "missing_cover", "missing_publisher"] as const)
        .map((metadata) => ({ region, metadata }))),
    ...(["all", "nonfiction", "fiction"] as const).flatMap((bookType) =>
      (["us", "international", "all"] as const).map((region) => ({ region, bookType }))),
    ...(["english", "all"] as const).map((language) => ({ region: "all" as const, language })),
    ...browse.books.slice(0, 30).flatMap((book) => [
      { region: "all" as const, awardIds: book.awardIds.slice(0, 2) },
      { region: "all" as const, publisherId: book.publisherId },
      { region: "all" as const, subject: book.subjects[0] },
      { region: "all" as const, topic: book.topics[0] },
    ]).filter((query) => Object.values(query).every(Boolean)),
  ];

  for (const query of queries) {
    const browseIds = filterBookCatalogRows(browse.books, query).map((row) => row.id).sort();
    const semanticIds = semanticRows.filter((row) => semanticRowMatchesFilters(row, query)).map((row) => row.bookId).sort();
    assert.deepEqual(semanticIds, browseIds, `Filter mismatch for ${JSON.stringify(query)}`);
  }
});
