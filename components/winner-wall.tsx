"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { WinnerCard } from "@/components/winner-card";
import type { RecentWinner } from "@/lib/browse-types";

/**
 * A wrapping grid of winner covers. Long lists start with the first few rows and a
 * button that shows the rest, so a prize with a century of winners doesn't bury the page.
 */
export function WinnerWall({
  winners,
  initialCount = 18,
  showPrize = true,
}: {
  winners: RecentWinner[];
  /** How many to show before "Show all". Lists only a little longer than this are shown in full. */
  initialCount?: number;
  showPrize?: boolean;
}) {
  const collapsible = winners.length > initialCount + 6;
  const [expanded, setExpanded] = useState(false);
  const visible = collapsible && !expanded ? winners.slice(0, initialCount) : winners;

  return (
    <div>
      <ol className="winner-wall">
        {visible.map((winner) => (
          <li key={winner.bookId}>
            <WinnerCard showPrize={showPrize} winner={winner} />
          </li>
        ))}
      </ol>
      {collapsible && !expanded ? (
        <button className="winner-wall-more focus-ring" onClick={() => setExpanded(true)} type="button">
          Show all <span className="plain-number">{winners.length.toLocaleString("en-US")}</span> winners
          <ChevronDown aria-hidden="true" size={15} />
        </button>
      ) : null}
    </div>
  );
}
