import assert from "node:assert/strict";
import test from "node:test";
import type { Book, SubjectDefinition, TopicDefinition } from "../../lib/types";
import { classifyBooksByTopic, secondarySubjectsFor, validateTaxonomy } from "./taxonomy";

const topicDefinitions = [
  "Gender & Feminism",
  "LGBTQ History & Life",
  "Essays & Cultural Criticism",
  "War & Military Strategy",
].map((name, index) => ({ id: `topic-${index}`, name, description: name, sortOrder: index })) as TopicDefinition[];

function book(overrides: Partial<Book>): Book {
  return {
    id: "book-test",
    slug: "test",
    title: "Test",
    authors: [{ id: "person-test", name: "Test Author" }],
    isbn13: [],
    subjects: [],
    topics: [],
    centralFigures: [],
    links: {},
    sourceIds: [],
    ...overrides,
  } as Book;
}

test("fiction books skip the nonfiction keyword topic classifier", () => {
  const novel = book({
    id: "book-a-clubbable-woman-reginald-hill",
    title: "A Clubbable Woman",
    bookType: "fiction",
    primarySubject: "General Fiction",
    subjects: ["General Fiction"],
  });
  const history = book({
    id: "book-a-history-of-war",
    title: "Women at War",
    primarySubject: "History",
    subjects: ["History"],
  });
  const books = new Map([[novel.id, novel], [history.id, history]]);

  const { report } = classifyBooksByTopic({
    books,
    topicDefinitions,
    generatedTopics: { books: {} },
    curatedBookTopicIds: new Set(),
  });

  assert.deepEqual(novel.topics, []);
  assert.equal(novel.primaryTopic, undefined);
  assert.ok(history.topics.includes("Gender & Feminism"));
  assert.ok(history.topics.includes("War & Military Strategy"));
  assert.ok(!report.some((row) => row.bookId === novel.id), "untopiced fiction should not flood the review report");
});

test("fiction keeps curated topics and passes taxonomy validation without one", () => {
  const curated = book({
    id: "book-curated-novel",
    title: "Curated Novel",
    bookType: "fiction",
    primarySubject: "General Fiction",
    subjects: ["General Fiction"],
    primaryTopic: "War & Military Strategy",
    topics: ["War & Military Strategy"],
  });
  const bare = book({
    id: "book-bare-novel",
    title: "Bare Novel",
    bookType: "fiction",
    primarySubject: "General Fiction",
    subjects: ["General Fiction"],
  });
  const books = new Map([[curated.id, curated], [bare.id, bare]]);

  classifyBooksByTopic({
    books,
    topicDefinitions,
    generatedTopics: { books: {} },
    curatedBookTopicIds: new Set([curated.id]),
  });
  assert.deepEqual(curated.topics, ["War & Military Strategy"]);

  const subjectDefinitions = [
    { id: "general-fiction", name: "General Fiction", bookType: "fiction", description: "", sortOrder: 1 },
  ] as SubjectDefinition[];
  const report = validateTaxonomy({ books, subjectDefinitions, topicDefinitions });
  assert.deepEqual(report.topicErrors, []);

  const untopicedNonfiction = book({ id: "book-nf", primarySubject: "General Fiction", subjects: ["General Fiction"] });
  const nfReport = validateTaxonomy({ books: new Map([[untopicedNonfiction.id, untopicedNonfiction]]), subjectDefinitions, topicDefinitions });
  assert.ok(nfReport.topicErrors.some((error) => error.includes("missing primaryTopic")));
});

test("books carry the classifier's secondary subjects and tags after the primary, or reviewed curation instead", () => {
  const allowed = new Set(["Literary Fiction", "Historical Fiction", "Mystery, Crime & Thriller", "Magical Realism"]);
  const llmClassification = { primarySubject: "Literary Fiction", secondarySubjects: ["Historical Fiction", "Literary Fiction", "Biography"], tags: ["Magical Realism"] };
  assert.deepEqual(
    secondarySubjectsFor({ subject: "Literary Fiction", curatedSubjects: [], llmClassification, allowed }),
    ["Historical Fiction", "Magical Realism"],
  );
  assert.deepEqual(
    secondarySubjectsFor({ subject: "Historical Fiction", curatedSubjects: ["Historical Fiction", "Mystery, Crime & Thriller"], llmClassification, allowed }),
    ["Mystery, Crime & Thriller"],
  );
  assert.deepEqual(
    secondarySubjectsFor({ subject: "Literary Fiction", curatedSubjects: [], llmClassification: { ...llmClassification, reviewStatus: "rejected" as const }, allowed }),
    [],
  );
});

test("subject validation accepts secondary subjects but never a secondary-only tag as primary", () => {
  const subjectDefinitions = [
    { id: "literary-fiction", name: "Literary Fiction", bookType: "fiction", description: "", sortOrder: 1 },
    { id: "magical-realism", name: "Magical Realism", bookType: "fiction", description: "", sortOrder: 2, secondaryOnly: true },
  ] as SubjectDefinition[];
  const withTag = book({ id: "book-tagged", bookType: "fiction", primarySubject: "Literary Fiction", subjects: ["Literary Fiction", "Magical Realism"] });
  const tagPrimary = book({ id: "book-tag-primary", bookType: "fiction", primarySubject: "Magical Realism", subjects: ["Magical Realism"] });
  const repeated = book({ id: "book-repeated", bookType: "fiction", primarySubject: "Literary Fiction", subjects: ["Literary Fiction", "Literary Fiction"] });
  const report = validateTaxonomy({ books: new Map([withTag, tagPrimary, repeated].map((item) => [item.id, item])), subjectDefinitions, topicDefinitions });
  assert.equal(report.subjectErrors.some((error) => error.startsWith("book-tagged")), false);
  assert.ok(report.subjectErrors.some((error) => error.startsWith("book-tag-primary") && error.includes("secondary-only")));
  assert.ok(report.subjectErrors.some((error) => error.startsWith("book-repeated") && error.includes("distinct")));
});
