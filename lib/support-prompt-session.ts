/**
 * Decides when to show the small donation card. The rules:
 *
 * - Ask at a moment when the site has clearly been useful: after ten books
 *   (four for someone on their third day of visits), the third saved book, or a share.
 * - Ask at most once per visit.
 * - After the card is closed, wait 30 days; after it is closed twice, 90 days.
 * - After someone clicks any Donate link, wait 180 days. A donation (the /thanks page) stops it for good.
 *
 * The state lives in the reader's own browser. Nothing is sent anywhere.
 */

export const SUPPORT_STORAGE_KEY = "book-prize-support";
export const SUPPORT_PROMPT_BOOK_THRESHOLD = 10;
export const SUPPORT_PROMPT_RETURNING_BOOK_THRESHOLD = 4;
export const SUPPORT_PROMPT_SAVED_THRESHOLD = 3;
const RETURNING_VISIT_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export type SupportPromptReason = "books" | "saved" | "shared";

export type SupportState = {
  /** Distinct books opened, added up across visits. */
  bookViews: number;
  /** Books saved, added up across visits. */
  savedBooks: number;
  /** Up to the last few days (YYYY-MM-DD) with a visit. */
  visitDays: string[];
  dismissals: number;
  dismissedAt?: number;
  donateClickedAt?: number;
  donatedAt?: number;
};

export type SupportMoment = { kind: "book-view" } | { kind: "saved" } | { kind: "shared" };

export function emptySupportState(): SupportState {
  return { bookViews: 0, savedBooks: 0, visitDays: [], dismissals: 0 };
}

export function parseSupportState(raw: string | null | undefined): SupportState {
  if (!raw) return emptySupportState();
  try {
    const value = JSON.parse(raw) as Partial<SupportState>;
    const number = (input: unknown) => (typeof input === "number" && Number.isFinite(input) && input >= 0 ? input : undefined);
    const state: SupportState = {
      bookViews: number(value.bookViews) ?? 0,
      savedBooks: number(value.savedBooks) ?? 0,
      visitDays: Array.isArray(value.visitDays) ? value.visitDays.filter((day): day is string => typeof day === "string").slice(-RETURNING_VISIT_DAYS) : [],
      dismissals: number(value.dismissals) ?? 0,
      dismissedAt: number(value.dismissedAt),
      donateClickedAt: number(value.donateClickedAt),
      donatedAt: number(value.donatedAt),
    };
    for (const key of ["dismissedAt", "donateClickedAt", "donatedAt"] as const) if (state[key] === undefined) delete state[key];
    return state;
  } catch {
    return emptySupportState();
  }
}

export function recordVisitDay(state: SupportState, now: number): SupportState {
  const day = new Date(now).toISOString().slice(0, 10);
  if (state.visitDays.includes(day)) return state;
  return { ...state, visitDays: [...state.visitDays, day].slice(-RETURNING_VISIT_DAYS) };
}

export function isReturningReader(state: SupportState) {
  return state.visitDays.length >= RETURNING_VISIT_DAYS;
}

/** Whether the card may appear at all right now, whatever prompted it. */
export function supportPromptAllowed(state: SupportState, now: number) {
  if (state.donatedAt) return false;
  if (state.donateClickedAt && now - state.donateClickedAt < 180 * DAY_MS) return false;
  if (state.dismissedAt) {
    const snoozeDays = state.dismissals >= 2 ? 90 : 30;
    if (now - state.dismissedAt < snoozeDays * DAY_MS) return false;
  }
  return true;
}

/** Records a moment and says whether it should bring up the card. */
export function recordSupportMoment(
  state: SupportState,
  moment: SupportMoment,
  now: number,
): { state: SupportState; reason: SupportPromptReason | null } {
  let next = state;
  let reason: SupportPromptReason | null = null;
  if (moment.kind === "book-view") {
    next = { ...state, bookViews: state.bookViews + 1 };
    const threshold = isReturningReader(state) ? SUPPORT_PROMPT_RETURNING_BOOK_THRESHOLD : SUPPORT_PROMPT_BOOK_THRESHOLD;
    // Ask when the count reaches the threshold, and again every ten books after a snooze ends.
    if (next.bookViews >= threshold && (next.bookViews - threshold) % SUPPORT_PROMPT_BOOK_THRESHOLD === 0) reason = "books";
  } else if (moment.kind === "saved") {
    next = { ...state, savedBooks: state.savedBooks + 1 };
    if (next.savedBooks === SUPPORT_PROMPT_SAVED_THRESHOLD) reason = "saved";
  } else {
    reason = "shared";
  }
  return { state: next, reason: reason && supportPromptAllowed(next, now) ? reason : null };
}

export function dismissSupportPrompt(state: SupportState, now: number): SupportState {
  return { ...state, dismissedAt: now, dismissals: state.dismissals + 1 };
}

export function recordDonateClick(state: SupportState, now: number): SupportState {
  return { ...state, donateClickedAt: now };
}

export function recordDonation(state: SupportState, now: number): SupportState {
  return { ...state, donatedAt: now };
}

/**
 * Counts each book once per visit. The drawer passes ids like "book-<slug>" and book
 * pages pass the slug, so the "book-" prefix is removed before comparing.
 */
export function recordDistinctBookView(viewedBooks: Set<string>, bookId: string) {
  const bookKey = bookId.trim().replace(/^book-/, "");
  if (!bookKey || viewedBooks.has(bookKey)) {
    return { added: false, count: viewedBooks.size };
  }

  viewedBooks.add(bookKey);
  return { added: true, count: viewedBooks.size };
}
