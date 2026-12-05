import assert from "node:assert/strict";
import test from "node:test";
import { rowProblem, sourceForRow, type AgentRow } from "./import-sourced-summaries";

const known = new Set(["book-a"]);
const summary = "A young surveyor arrives in a remote river town and is drawn into a long dispute between two families over land, water and an old debt that neither side will name.";
const good: AgentRow = {
  bookId: "book-a",
  status: "found",
  summary,
  sourceUrl: "https://en.wikipedia.org/wiki/Example",
  sourceTitle: "Example (novel)",
  sourceType: "wikipedia",
  matchEvidence: "Example is a 1971 novel by A. Author",
};

test("accepts a found row with a cited page", () => {
  assert.equal(rowProblem(good, known, false), undefined);
});

test("rejects rows without a usable match or source", () => {
  assert.equal(rowProblem({ ...good, bookId: "book-z" }, known, false), "unknown book id");
  assert.equal(rowProblem({ ...good, status: "uncertain" }, known, false), "uncertain match");
  assert.equal(rowProblem({ ...good, status: "uncertain" }, known, true), undefined);
  assert.equal(rowProblem({ ...good, summary: "Too short." }, known, false), "summary shorter than 150 characters");
  assert.equal(rowProblem({ ...good, summary: `${summary} “Dazzling,” said one critic.` }, known, false), "summary contains a quotation");
  assert.equal(rowProblem({ ...good, sourceUrl: "" }, known, false), "missing or invalid source URL");
  assert.equal(rowProblem({ ...good, sourceUrl: "https://www.sparknotes.com/lit/x" }, known, false), "blocked source host www.sparknotes.com");
  assert.equal(rowProblem({ ...good, matchEvidence: " " }, known, false), "no match evidence");
});

test("labels the source by type and says an agent wrote the summary", () => {
  const source = sourceForRow(good, "a", "2026-12-04T00:00:00.000Z");
  assert.equal(source.id, "source-sourced-summary-a");
  assert.equal(source.confidence, "secondary");
  assert.equal(source.field, "summary");
  assert.match(source.note ?? "", /AI agent/);
  assert.equal(sourceForRow({ ...good, sourceType: "publisher" }, "a", "x").confidence, "official");
  assert.equal(sourceForRow({ ...good, sourceType: "blog" }, "a", "x").confidence, "unknown");
});
