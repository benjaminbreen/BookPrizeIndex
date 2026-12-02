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

export function SemanticLoadingState({ query, candidateCount }: { query: string; candidateCount?: number }) {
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
    <div className="semantic-loading-state" aria-live="polite" role="status">
      <span className="semantic-loading-mark" aria-hidden="true" />
      <div>
        <p className="semantic-loading-title" key={stage}>{STAGES[stage].title}</p>
        <p className="semantic-loading-copy">{copy}</p>
      </div>
    </div>
  );
}
