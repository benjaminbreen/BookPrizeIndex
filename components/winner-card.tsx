"use client";

import Link from "next/link";
import { useState } from "react";
import { CoverImg, TypographicCover } from "@/components/cover-image";
import type { RecentWinner } from "@/lib/browse-types";

/**
 * A prize-winning book as a cover with a year seal. Used on the homepage shelf,
 * the winners-by-year grid on prize pages, and the /winners/[year] pages.
 */
export function WinnerCard({ winner, showPrize = true }: { winner: RecentWinner; showPrize?: boolean }) {
  const [imageFailed, setImageFailed] = useState(false);
  const hasImage = Boolean(winner.thumbnailUrl) && !imageFailed;

  return (
    <Link className="winner-card focus-ring" href={`/books/${winner.slug}`}>
      <span className="winner-card-cover">
        {hasImage ? (
          <CoverImg alt="" decoding="async" loading="lazy" onError={() => setImageFailed(true)} src={winner.thumbnailUrl} />
        ) : (
          <TypographicCover author={winner.author} size="medium" title={winner.title} />
        )}
        <span aria-hidden="true" className="winner-card-seal">
          {winner.year}
        </span>
      </span>
      {showPrize ? (
        <span className="winner-card-prize">
          <span className="sr-only">Winner, </span>
          {winner.prize}
        </span>
      ) : (
        <span className="sr-only">Winner in {winner.year}: </span>
      )}
      <span className={`winner-card-title ${showPrize ? "" : "winner-card-title-first"}`}>{winner.title}</span>
      <span className="winner-card-author">{winner.author}</span>
    </Link>
  );
}
