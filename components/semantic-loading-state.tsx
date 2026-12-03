"use client";

import { useEffect, useState } from "react";

/**
 * Loading message for a Meaning search. The stages follow what the search
 * does: interpret the query, compare it with each book's description, then rank. The
 * timings are approximate; the message only moves forward.
 */
const STAGES = [
  { after: 0, title: "Reading your search" },
  { after: 1200, title: "Comparing books" },
  { after: 3000, title: "Ranking the closest matches" },
  { after: 7000, title: "Still working" },
];

export function SemanticLoadingState({
  query,
  candidateCount,
  skeleton = false,
}: {
  query: string;
  candidateCount?: number;
  /** Show placeholder rows beneath the message, for views where the results area is otherwise empty. */
  skeleton?: boolean;
}) {
  const [stage, setStage] = useState(0);

  useEffect(() => {
    setStage(0);
    const timers = STAGES.slice(1).map((item, index) => window.setTimeout(() => setStage(index + 1), item.after));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [query]);

  const books = candidateCount === undefined
    ? "every book allowed by the current filters"
    : `${candidateCount.toLocaleString("en-US")} ${candidateCount === 1 ? "book" : "books"}`;
  const copy = [
    `Working out what “${query.trim()}” is asking for.`,
    `Comparing it with ${books}, by what each is about.`,
    "Putting the closest matches first.",
    "Long or unusual searches can take a few seconds more.",
  ][stage];

  return (
    <LoadingFrame skeleton={skeleton} progressKey={query}>
      <p className="semantic-loading-title" key={stage}>{STAGES[stage].title}</p>
      <p className="semantic-loading-copy">{copy}</p>
    </LoadingFrame>
  );
}

/** Loading state for a page of catalog results that is not a Meaning search. */
export function CatalogLoadingState() {
  return (
    <LoadingFrame skeleton>
      <p className="semantic-loading-title">Updating the catalog</p>
      <p className="semantic-loading-copy">Loading this page of books.</p>
    </LoadingFrame>
  );
}

// Widths for the placeholder title and author lines, varied so the rows read as a list of books.
const SKELETON_ROWS = [
  [68, 34],
  [52, 41],
  [77, 29],
  [46, 37],
  [61, 32],
  [55, 44],
];

function LoadingFrame({ children, progressKey, skeleton }: { children: React.ReactNode; progressKey?: string; skeleton: boolean }) {
  return (
    <div className="catalog-loading" aria-live="polite" role="status">
      <span className="catalog-loading-progress" aria-hidden="true" key={progressKey} />
      <div className="semantic-loading-state">
        <span className="semantic-loading-mark" aria-hidden="true" />
        <div>{children}</div>
      </div>
      {skeleton ? (
        <div className="catalog-skeleton" aria-hidden="true">
          {SKELETON_ROWS.map(([title, author], index) => (
            <div className="catalog-skeleton-row" key={index} style={{ animationDelay: `${120 + index * 70}ms` }}>
              <span className="catalog-skeleton-cover" />
              <span className="catalog-skeleton-lines">
                <span className="catalog-skeleton-line catalog-skeleton-title" style={{ width: `${title}%` }} />
                <span className="catalog-skeleton-line" style={{ width: `${author}%` }} />
                <span className="catalog-skeleton-line catalog-skeleton-meta" />
              </span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
