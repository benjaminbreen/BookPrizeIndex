import assert from "node:assert/strict";
import test from "node:test";
import {
  dismissSupportPrompt,
  emptySupportState,
  parseSupportState,
  recordDistinctBookView,
  recordDonateClick,
  recordDonation,
  recordSupportMoment,
  recordVisitDay,
  SUPPORT_PROMPT_BOOK_THRESHOLD,
  SUPPORT_PROMPT_RETURNING_BOOK_THRESHOLD,
  type SupportMoment,
  type SupportState,
} from "./support-prompt-session";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 2, 12);

function replay(state: SupportState, moments: SupportMoment[], now = NOW) {
  const reasons = [];
  for (const moment of moments) {
    const result = recordSupportMoment(state, moment, now);
    state = result.state;
    reasons.push(result.reason);
  }
  return { state, reasons };
}

const views = (count: number): SupportMoment[] => Array.from({ length: count }, () => ({ kind: "book-view" }));

test("counts distinct book records and reaches the prompt threshold on the tenth", () => {
  const viewedBooks = new Set<string>();

  for (let index = 1; index < SUPPORT_PROMPT_BOOK_THRESHOLD; index += 1) {
    const result = recordDistinctBookView(viewedBooks, `book-record-${index}`);
    assert.equal(result.added, true);
    assert.equal(result.count, index);
    assert.ok(result.count < SUPPORT_PROMPT_BOOK_THRESHOLD);
  }

  const thresholdResult = recordDistinctBookView(viewedBooks, "book-record-10");
  assert.deepEqual(thresholdResult, { added: true, count: SUPPORT_PROMPT_BOOK_THRESHOLD });
});

test("does not count the same book twice across a drawer id and normalized route id", () => {
  const viewedBooks = new Set<string>();
  const drawerBookId = "book-book-of-eels-patrik-svensson";
  const routeSlug = "book-of-eels-patrik-svensson";

  assert.deepEqual(recordDistinctBookView(viewedBooks, drawerBookId), { added: true, count: 1 });
  assert.deepEqual(recordDistinctBookView(viewedBooks, `book-${routeSlug}`), { added: false, count: 1 });
});

test("ignores empty book ids", () => {
  assert.deepEqual(recordDistinctBookView(new Set<string>(), "  "), { added: false, count: 0 });
});

test("asks on the tenth book for a new reader", () => {
  const { reasons } = replay(emptySupportState(), views(SUPPORT_PROMPT_BOOK_THRESHOLD));
  assert.deepEqual(reasons.slice(0, -1).filter(Boolean), []);
  assert.equal(reasons.at(-1), "books");
});

test("asks sooner for someone on their third day of visits", () => {
  let state = emptySupportState();
  for (const offset of [2, 1, 0]) state = recordVisitDay(state, NOW - offset * DAY);
  const { reasons } = replay(state, views(SUPPORT_PROMPT_RETURNING_BOOK_THRESHOLD));
  assert.equal(reasons.at(-1), "books");
});

test("asks on the third saved book and after a share", () => {
  const saved = replay(emptySupportState(), [{ kind: "saved" }, { kind: "saved" }, { kind: "saved" }, { kind: "saved" }]);
  assert.deepEqual(saved.reasons, [null, null, "saved", null]);
  assert.equal(replay(emptySupportState(), [{ kind: "shared" }]).reasons[0], "shared");
});

test("waits 30 days after the first dismissal and 90 after the second", () => {
  let state = dismissSupportPrompt(emptySupportState(), NOW);
  assert.equal(recordSupportMoment(state, { kind: "shared" }, NOW + 29 * DAY).reason, null);
  assert.equal(recordSupportMoment(state, { kind: "shared" }, NOW + 31 * DAY).reason, "shared");
  state = dismissSupportPrompt(state, NOW + 31 * DAY);
  assert.equal(recordSupportMoment(state, { kind: "shared" }, NOW + 100 * DAY).reason, null);
  assert.equal(recordSupportMoment(state, { kind: "shared" }, NOW + 122 * DAY).reason, "shared");
});

test("stays quiet after a Donate click, and for good after a donation", () => {
  const clicked = recordDonateClick(emptySupportState(), NOW);
  assert.equal(recordSupportMoment(clicked, { kind: "shared" }, NOW + 179 * DAY).reason, null);
  assert.equal(recordSupportMoment(clicked, { kind: "shared" }, NOW + 181 * DAY).reason, "shared");
  const donated = recordDonation(emptySupportState(), NOW);
  assert.equal(recordSupportMoment(donated, { kind: "shared" }, NOW + 1000 * DAY).reason, null);
});

test("reads damaged or missing saved state as a fresh start", () => {
  assert.deepEqual(parseSupportState(null), emptySupportState());
  assert.deepEqual(parseSupportState("{not json"), emptySupportState());
  assert.deepEqual(parseSupportState(JSON.stringify({ bookViews: -4, visitDays: [1, "2026-12-01"] })), {
    ...emptySupportState(),
    visitDays: ["2026-12-01"],
  });
});
