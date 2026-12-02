"use client";

import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CoverImg, TypographicCover } from "@/components/cover-image";
import type { RecentWinner } from "@/lib/browse-types";

/**
 * A horizontal shelf of the latest prize winners, shown under the homepage search.
 * It scrolls by touch, trackpad, or the arrow buttons, and snaps to each book.
 */
export function RecentWinnersShelf({ winners }: { winners: RecentWinner[] }) {
  const trackRef = useRef<HTMLOListElement>(null);
  const [edges, setEdges] = useState({ atStart: true, atEnd: false });

  const updateEdges = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const maxScroll = track.scrollWidth - track.clientWidth;
    setEdges({ atStart: track.scrollLeft <= 4, atEnd: track.scrollLeft >= maxScroll - 4 });
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    // A new filter brings a new set of books; start again from the first one.
    track.scrollTo({ left: 0 });
    updateEdges();
    const observer = new ResizeObserver(updateEdges);
    observer.observe(track);
    return () => observer.disconnect();
  }, [updateEdges, winners]);

  if (!winners.length) return null;

  const years = [...new Set(winners.map((winner) => winner.year))].sort((a, b) => a - b);
  const yearLabel = years.length === 1 ? String(years[0]) : `${years[0]}–${String(years.at(-1)).slice(-2)}`;

  function scrollShelf(direction: -1 | 1) {
    const track = trackRef.current;
    if (!track) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    track.scrollBy({ left: direction * track.clientWidth * 0.82, behavior: reduceMotion ? "auto" : "smooth" });
  }

  return (
    <section aria-labelledby="winners-shelf-title" className="winners-shelf">
      <div className="winners-shelf-head mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div>
          <p className="winners-shelf-eyebrow">Recently honored</p>
          <h2 className="winners-shelf-title" id="winners-shelf-title">
            {yearLabel} prize winners
          </h2>
        </div>
        <div className="winners-shelf-nav">
          <button
            aria-controls="winners-shelf-track"
            aria-label="Show earlier books on the shelf"
            className="winners-shelf-arrow focus-ring"
            disabled={edges.atStart}
            onClick={() => scrollShelf(-1)}
            type="button"
          >
            <ArrowLeft aria-hidden="true" size={16} />
          </button>
          <button
            aria-controls="winners-shelf-track"
            aria-label="Show more books on the shelf"
            className="winners-shelf-arrow focus-ring"
            disabled={edges.atEnd}
            onClick={() => scrollShelf(1)}
            type="button"
          >
            <ArrowRight aria-hidden="true" size={16} />
          </button>
        </div>
      </div>
      <div className={`winners-shelf-viewport ${edges.atStart ? "" : "winners-shelf-fade-start"} ${edges.atEnd ? "" : "winners-shelf-fade-end"}`}>
        <ol className="winners-shelf-track" id="winners-shelf-track" onScroll={updateEdges} ref={trackRef}>
          {winners.map((winner, index) => (
            <li className="winners-shelf-item" key={winner.bookId} style={{ "--shelf-index": Math.min(index, 8) } as React.CSSProperties}>
              <WinnerCard winner={winner} />
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function WinnerCard({ winner }: { winner: RecentWinner }) {
  const [imageFailed, setImageFailed] = useState(false);
  const hasImage = Boolean(winner.thumbnailUrl) && !imageFailed;

  return (
    <Link className="winner-card focus-ring" href={`/books/${winner.slug}`}>
      <span className="winner-card-cover">
        {hasImage ? (
          <CoverImg
            alt=""
            decoding="async"
            loading="lazy"
            onError={() => setImageFailed(true)}
            src={winner.thumbnailUrl}
          />
        ) : (
          <TypographicCover author={winner.author} size="medium" title={winner.title} />
        )}
        <span aria-hidden="true" className="winner-card-seal">
          {winner.year}
        </span>
      </span>
      <span className="winner-card-prize">
        <span className="sr-only">Winner, </span>
        {winner.prize}
      </span>
      <span className="winner-card-title">{winner.title}</span>
      <span className="winner-card-author">{winner.author}</span>
    </Link>
  );
}
