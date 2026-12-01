import assert from "node:assert/strict";
import test from "node:test";
import type { Book, SubjectDefinition, TopicDefinition } from "../../lib/types";
import { classifyBooksByTopic, validateTaxonomy } from "./taxonomy";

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
