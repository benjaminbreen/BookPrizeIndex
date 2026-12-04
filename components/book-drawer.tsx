"use client";

import { CoverImg, TypographicCover } from "@/components/cover-image";
import Link from "next/link";
import { Check, ChevronLeft, ChevronRight, Clipboard, ExternalLink, FileText, Link2, X } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { BookRetailerLinks } from "@/components/book-retailer-links";
import { LibraryLookupLink } from "@/components/library-lookup-link";
import { SaveBookControl } from "@/components/save-book-control";
import { useSupportPrompt } from "@/components/support-prompt";
import type { BookDrawerAppearance, BookDrawerPayload } from "@/lib/book-drawer-types";
import { ShelfNeighborhood } from "@/components/shelf-neighborhood";
import { bookDetailUrl } from "@/lib/book-detail-url";
import { recognitionContributions, recognitionWeight, winsLabel } from "@/lib/recognition-score";
import { rollupSubjectName, rollupSubjectSlug } from "@/lib/subject-rollup";
import { savedBookInputFromBook } from "@/lib/saved-library-types";
import type { Book, WikipediaBookEvidence } from "@/lib/types";

const DRAWER_EXIT_MS = 360;
const SWIPE_CLOSE_DISTANCE = 96;
const drawerScrollPositions = new Map<string, number>();

/**
 * Lets a touch user drag the drawer away: down for the bottom sheet on phones,
 * right for the side panel on wider screens. A short drag springs back.
 */
function useSwipeToClose(panelRef: React.RefObject<HTMLElement | null>, onClose: () => void, enabled: boolean) {
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || !enabled) return;
    let start: { x: number; y: number; time: number } | null = null;
    let offset = 0;
    let axis: "x" | "y" | null = null;
    let dismissed = false;
    const sheet = () => window.matchMedia("(max-width: 639px)").matches;
    // Clear any position left by an earlier swipe if the drawer reopens before it unmounts.
    panel.style.transition = "";
    panel.style.transform = "";

    const reset = () => {
      panel.style.transition = "";
      panel.style.transform = "";
      start = null;
      offset = 0;
      axis = null;
    };
    const onStart = (event: TouchEvent) => {
      if (event.touches.length !== 1) return;
      const touch = event.touches[0];
      start = { x: touch.clientX, y: touch.clientY, time: event.timeStamp };
    };
    const onMove = (event: TouchEvent) => {
      if (!start) return;
      const touch = event.touches[0];
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (!axis) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        axis = Math.abs(dy) > Math.abs(dx) ? "y" : "x";
      }
      const wanted = sheet() ? "y" : "x";
      // Only drag the sheet down from the very top, so ordinary scrolling still works.
      if (axis !== wanted || (wanted === "y" && panel.scrollTop > 0)) {
        start = null;
        return;
      }
      offset = Math.max(0, wanted === "y" ? dy : dx);
      panel.style.transition = "none";
      panel.style.transform = wanted === "y" ? `translateY(${offset}px)` : `translateX(${offset}px)`;
    };
    const onEnd = (event: TouchEvent) => {
      if (!start) return reset();
      const speed = offset / Math.max(1, event.timeStamp - start.time);
      if (offset > SWIPE_CLOSE_DISTANCE || (offset > 32 && speed > 0.6)) {
        // Leave the panel where the finger let go and fade it from there.
        dismissed = true;
        panel.style.transition = "opacity 240ms ease";
        start = null;
        onClose();
        return;
      }
      reset();
    };

    panel.addEventListener("touchstart", onStart, { passive: true });
    panel.addEventListener("touchmove", onMove, { passive: true });
    panel.addEventListener("touchend", onEnd);
    panel.addEventListener("touchcancel", reset);
    return () => {
      panel.removeEventListener("touchstart", onStart);
      panel.removeEventListener("touchmove", onMove);
      panel.removeEventListener("touchend", onEnd);
      panel.removeEventListener("touchcancel", reset);
      if (!dismissed) reset();
    };
  }, [enabled, onClose, panelRef]);
}

type BookDrawerSnapshot = {
  payload: BookDrawerPayload;
  currentLabel?: string;
};

export function BookDrawer({
  bookId,
  currentLabel,
  onNext,
  onPrevious,
  onClose,
}: {
  bookId: string | null;
  currentLabel?: string;
  onNext?: () => void;
  onPrevious?: () => void;
  onClose: () => void;
}) {
  const [payload, setPayload] = useState<BookDrawerPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [snapshot, setSnapshot] = useState<BookDrawerSnapshot | null>(null);
  const [isClosing, setIsClosing] = useState(false);
  const [hasEntered, setHasEntered] = useState(false);
  const [citationCopied, setCitationCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const panelRef = useRef<HTMLElement | null>(null);
  const isDrawerRequested = bookId !== null;
  const { recordBookView } = useSupportPrompt();

  useEffect(() => {
    if (!bookId) {
      setPayload(null);
      setLoadError(null);
      return;
    }
    const controller = new AbortController();
    setLoadError(null);
    void fetch(bookDetailUrl(bookId), { signal: controller.signal })
      .then(async (response) => {
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error ?? `Book request failed (${response.status}).`);
        setPayload(result as BookDrawerPayload);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setLoadError(error instanceof Error ? error.message : "Could not load this book.");
      });
    return () => controller.abort();
  }, [bookId]);

  useEffect(() => {
    if (!isDrawerRequested) return;
    setIsClosing(false);
    setHasEntered(false);
    let secondFrame = 0;
    const firstFrame = window.requestAnimationFrame(() => {
      secondFrame = window.requestAnimationFrame(() => setHasEntered(true));
    });
    return () => {
      window.cancelAnimationFrame(firstFrame);
      window.cancelAnimationFrame(secondFrame);
    };
  }, [isDrawerRequested]);

  useEffect(() => {
    if (!bookId || !payload || payload.book.id !== bookId) return;
    setSnapshot({ payload, currentLabel });
    recordBookView(payload.book.id);
    setCitationCopied(false);
    setLinkCopied(false);
  }, [bookId, currentLabel, payload, recordBookView]);

  useEffect(() => {
    if (bookId) return;
    if (!snapshot) {
      setHasEntered(false);
      return;
    }
    setIsClosing(true);
    setHasEntered(false);
    const timeout = window.setTimeout(() => {
      setSnapshot(null);
      setIsClosing(false);
    }, DRAWER_EXIT_MS);

    return () => window.clearTimeout(timeout);
  }, [bookId, snapshot]);

  useEffect(() => {
    if (!snapshot || isClosing) return;

    function onKeyDown(event: KeyboardEvent) {
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
      if (event.key === "ArrowLeft" && onPrevious) {
        event.preventDefault();
        onPrevious();
      }
      if (event.key === "ArrowRight" && onNext) {
        event.preventDefault();
        onNext();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isClosing, onClose, onNext, onPrevious, snapshot]);

  // Reopening a book returns to where the reader left it; a new book starts at the top.
  const shownBookId = snapshot?.payload.book.id;
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || !shownBookId) return;
    panel.scrollTo({ top: drawerScrollPositions.get(shownBookId) ?? 0 });
    const remember = () => {
      drawerScrollPositions.delete(shownBookId);
      drawerScrollPositions.set(shownBookId, panel.scrollTop);
      if (drawerScrollPositions.size > 50) {
        const oldest = drawerScrollPositions.keys().next().value;
        if (oldest !== undefined) drawerScrollPositions.delete(oldest);
      }
    };
    panel.addEventListener("scroll", remember, { passive: true });
    return () => panel.removeEventListener("scroll", remember);
  }, [shownBookId]);

  useSwipeToClose(panelRef, onClose, Boolean(snapshot) && !isClosing);

  const layerState = isClosing ? "is-closing" : hasEntered ? "is-open" : "is-entering";

  if (!snapshot) {
    if (!bookId) return null;
    return (
      <div className={`book-drawer-layer fixed inset-0 z-30 ${layerState}`}>
        <button aria-label="Close detail panel" className="book-drawer-backdrop absolute inset-0 bg-black/45 backdrop-blur-[1px]" onClick={onClose} />
        <aside className="book-drawer-panel absolute bottom-0 right-0 top-0 grid w-full max-w-[45rem] place-items-center border-l hairline bg-[var(--paper)] p-7 shadow-2xl">
          <div className="text-center">
            <p className="font-[var(--font-mono)] text-xs uppercase tracking-[0.18em] muted">Book record</p>
            <p className="mt-3 text-lg">{loadError ?? "Loading…"}</p>
            {loadError ? <button className="filter-action focus-ring mt-5 px-4 py-2" onClick={onClose} type="button">Close</button> : null}
          </div>
        </aside>
      </div>
    );
  }
  const renderedPayload = snapshot.payload;
  const renderedBook = renderedPayload.book;
  const renderedAppearances = renderedPayload.appearances;
  const renderedCurrentLabel = bookId === renderedBook.id ? currentLabel : snapshot.currentLabel;
  const imprint = renderedPayload.imprint;
  const publisher = renderedPayload.publisher;
  const stats = renderedPayload.stats;
  const wikipediaEvidence = renderedPayload.wikipediaEvidence;
  const wikipediaInfobox = wikipediaEvidence?.infobox;
  const wikipediaUrl = renderedBook.links.wikipedia ?? wikipediaEvidence?.url;
  const authorPlatforms = renderedPayload.authorPlatforms ?? [];
  const semanticProfile = renderedBook.experimentalSemanticProfile;
  const sortedAppearances = sortAwardAppearances(renderedAppearances);
  const winsCount = sortedAppearances.filter((appearance) => isWinningStatus(appearance.status)).length;
  const majorWinsCount = sortedAppearances.filter((appearance) => isWinningStatus(appearance.status) && appearance.award?.awardType === "major_award").length;
  // Each appearance's share of the score; the list is already in descending weight order.
  const pointContributions = recognitionContributions(
    sortedAppearances.map((appearance) => ({ prizeKey: appearance.award?.programId ?? appearance.awardId, weight: appearanceWeight(appearance) })),
  );
  const citation = formatCitation(renderedBook, publisher);
  const summaryPreview = renderedBook.displaySummary ?? renderedBook.summary ? makeSummaryPreview(renderedBook.displaySummary ?? renderedBook.summary ?? "") : "";

  function copyCitation() {
    setCitationCopied(true);
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(citation);
    }
    window.setTimeout(() => setCitationCopied(false), 1600);
  }

  function copyBookLink() {
    setLinkCopied(true);
    if (navigator.clipboard) {
      const bookUrl = new URL(`/books/${renderedBook.slug}`, window.location.origin).toString();
      void navigator.clipboard.writeText(bookUrl);
    }
    window.setTimeout(() => setLinkCopied(false), 1600);
  }

  return (
    <div className={`book-drawer-layer fixed inset-0 z-30 ${layerState}`}>
      <button aria-label="Close detail panel" className="book-drawer-backdrop absolute inset-0 bg-black/45 backdrop-blur-[1px]" onClick={onClose} />
      <aside ref={panelRef} className="book-drawer-panel absolute bottom-0 right-0 top-0 flex w-full max-w-[45rem] flex-col overflow-y-auto border-l hairline bg-[var(--paper)] p-5 shadow-2xl sm:p-7">
        <div className="book-drawer-section mb-5 flex items-center justify-between">
          <p className="font-[var(--font-mono)] text-xs uppercase tracking-[0.18em]">Book record</p>
          <div className="flex items-center gap-4">
            <button
              className="focus-ring grid h-10 w-10 place-items-center border hairline transition hover:bg-[var(--panel)] disabled:opacity-35"
              aria-label="Previous book"
              disabled={!onPrevious}
              onClick={onPrevious}
            >
              <ChevronLeft size={17} />
            </button>
            <p className="font-[var(--font-mono)] text-xs muted">{renderedCurrentLabel ?? "Record"}</p>
            <button
              className="focus-ring grid h-10 w-10 place-items-center border hairline transition hover:bg-[var(--panel)] disabled:opacity-35"
              aria-label="Next book"
              disabled={!onNext}
              onClick={onNext}
            >
              <ChevronRight size={17} />
            </button>
            <button className="focus-ring ml-3 grid h-10 w-10 place-items-center border hairline transition hover:bg-[var(--panel)]" onClick={onClose} aria-label="Close detail panel">
              <X size={17} />
            </button>
          </div>
        </div>

        {/* Phones: cover beside title, then summary, then a row of actions. Wider: cover and actions in a left column. */}
        <div className="book-drawer-section grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-4 gap-y-4 border-b hairline pb-5 sm:grid-cols-[8.5rem_1fr] sm:gap-6">
          <div className="col-start-1 row-start-1 w-[5.5rem] sm:w-auto">
            <MiniCover
              title={renderedBook.title}
              author={renderedBook.authors.map((author) => author.name).join(", ")}
              href={`/books/${renderedBook.slug}`}
              thumbnailUrl={renderedBook.thumbnailUrl}
            />
          </div>
          <div className="contents sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:block sm:self-center">
            <div className="col-start-2 row-start-1 self-center">
              <h2 className="text-[1.35rem] font-medium leading-[1.15] sm:text-[2.2rem] sm:leading-[1.12]">{renderedBook.title}</h2>
              <p className="mt-1.5 flex flex-wrap gap-x-2 text-base muted sm:mt-2.5 sm:text-lg">
                {renderedBook.authors.map((author) => (
                  <Link className="book-detail-text-link" href={`/authors/${author.id.replace(/^person-/, "")}`} key={author.id}>
                    {author.name}
                  </Link>
                ))}
              </p>
            </div>
            {summaryPreview ? (
              <p className="col-span-2 max-w-2xl font-[var(--font-serif)] text-base italic leading-7 muted sm:mt-3.5">
                {summaryPreview}{" "}
                <Link className="book-detail-text-link font-[var(--font-sans)] text-sm not-italic" href={`/books/${renderedBook.slug}`}>
                  Read more
                </Link>
              </p>
            ) : null}
          </div>
          <div className="col-span-2 row-start-3 flex flex-wrap gap-2 sm:col-span-1 sm:col-start-1 sm:row-start-2 sm:grid sm:content-start sm:justify-items-start sm:gap-3">
            <Link
              className="focus-ring touch-target inline-flex min-w-[6.5rem] flex-1 items-center justify-center gap-2 whitespace-nowrap border hairline px-3 py-2 text-sm transition hover:bg-[var(--panel)] max-sm:gap-1.5 max-sm:px-2 max-sm:text-[0.8rem] sm:w-32 sm:flex-none"
              href={`/books/${renderedBook.slug}`}
            >
              <FileText size={15} />
              Full record
            </Link>
            <SaveBookControl book={savedBookInputFromBook(renderedBook)} className="touch-target min-w-[6.5rem] flex-1 whitespace-nowrap max-sm:gap-1.5 max-sm:px-2 max-sm:text-[0.8rem] sm:flex-none" variant="drawer" />
            {wikipediaUrl ? (
              <a
                className="focus-ring touch-target inline-flex min-w-[6.5rem] flex-1 items-center justify-center gap-2 whitespace-nowrap border hairline px-3 py-2 text-sm transition hover:bg-[var(--panel)] max-sm:gap-1.5 max-sm:px-2 max-sm:text-[0.8rem] sm:w-32 sm:flex-none"
                href={wikipediaUrl}
                rel="noreferrer"
                target="_blank"
              >
                <WikipediaMark />
                Wikipedia
              </a>
            ) : null}
            {authorPlatforms.map((platform) => (
              <a
                aria-label={`Open ${platform.authorName}'s ${platform.title ?? "Substack"}`}
                className="focus-ring touch-target inline-flex min-w-[6.5rem] flex-1 items-center justify-center gap-2 whitespace-nowrap border hairline px-3 py-2 text-sm transition hover:bg-[var(--panel)] max-sm:gap-1.5 max-sm:px-2 max-sm:text-[0.8rem] sm:w-32 sm:flex-none"
                href={platform.url}
                key={`${platform.personId}-${platform.url}`}
                rel="noreferrer"
                target="_blank"
                title={`${platform.authorName} · ${platform.title ?? "Substack"}`}
              >
                <SubstackMark />
                Substack
              </a>
            ))}
          </div>
        </div>

        <div className="book-drawer-section grid grid-cols-4 border-b hairline py-3 font-[var(--font-mono)] text-center text-xs">
          <Metric detail={stats.majorWins ? `${stats.majorWins === stats.wins ? "all" : stats.majorWins} major` : undefined} label="Wins" value={stats.wins} />
          <Metric label="Lists" value={stats.lists} />
          <Metric label="Score" value={stats.score} />
          <Metric label="Year" value={renderedBook.publicationYear ?? 0} />
        </div>

        <dl className="book-drawer-section grid border-b hairline py-2 text-sm sm:grid-cols-2">
          <div className="sm:border-r hairline sm:pr-6">
            <Meta label="Publisher" value={metadataValue(publisher, wikipediaInfobox?.publisher, "Not yet sourced")} missing={!publisher && !wikipediaInfobox?.publisher} />
            <Meta label="Imprint" value={imprint ?? "Unknown"} missing={!imprint} />
            {renderedBook.originalLanguage && renderedBook.originalLanguage !== "en" ? (
              <Meta
                label="English edition"
                value={
                  renderedBook.englishEdition?.title
                    ? `${renderedBook.englishEdition.title}${
                        renderedBook.englishEdition.year ? ` (${renderedBook.englishEdition.year})` : ""
                      }`
                    : "None found"
                }
                missing={!renderedBook.englishEdition?.title}
              />
            ) : null}
            {renderedBook.translators?.length ? (
              <Meta label="Translated by" value={renderedBook.translators.join(", ")} />
            ) : null}
            <div className="grid gap-2 border-b hairline py-2.5">
              <dt className="font-[var(--font-mono)] text-xs uppercase tracking-[0.14em] muted">Primary subject</dt>
              <dd className="flex flex-wrap gap-2">
                {renderedBook.primarySubject ? <SubjectChip index={0} subject={renderedBook.primarySubject} /> : <span className="book-missing-value">Not yet classified</span>}
              </dd>
            </div>
          </div>
          <div className="sm:pl-6">
            <Meta label="Pages" value={metadataValue(renderedBook.pageCount ? `${renderedBook.pageCount} pp` : undefined, wikipediaInfobox?.pages, "Not yet sourced")} missing={!renderedBook.pageCount && !wikipediaInfobox?.pages} />
            <Meta label="Language" value="English" />
            <BookRetailerLinks book={renderedBook} compact />
          </div>
        </dl>

        {renderedPayload.shelfNeighborhood ? (
          <div className="book-drawer-section mt-6">
            <ShelfNeighborhood mode="drawer" neighborhood={renderedPayload.shelfNeighborhood} />
          </div>
        ) : null}

        <div className="book-drawer-section mt-5">
          <div className="flex items-center justify-between">
            <h3 className="font-[var(--font-mono)] text-xs uppercase tracking-[0.18em]">Award history</h3>
            <p className="font-[var(--font-mono)] text-xs muted">
              <span className="plain-number">{winsLabel(winsCount, majorWinsCount)}</span> · <span className="plain-number">{sortedAppearances.length}</span> total
            </p>
          </div>
          <div className="mt-4 border hairline">
            {sortedAppearances.map((appearance, index) => {
              const award = appearance.award;
              const points = pointContributions[index];
              const isMajor = award?.awardType === "major_award";
              const isWinner = isWinningStatus(appearance.status);
              return (
                <div
                  className={`award-history-link grid grid-cols-[auto_minmax(0,1fr)_auto_auto_auto] items-center gap-x-3 gap-y-1 sm:grid-cols-[1fr_auto_auto_auto_auto_auto] sm:gap-4 border-b hairline px-4 py-3 text-sm transition last:border-b-0 hover:bg-[var(--accent-soft)] ${isWinner ? "award-history-winner" : ""} ${isMajor ? "award-history-major" : ""}`}
                  key={appearance.id}
                >
                  <Link className="award-history-award-title focus-ring col-span-full transition hover:text-[var(--accent)] sm:col-span-1" href={award ? `/awards/${award.slug}` : "#"}>
                    <span>{award?.name}</span>
                    {isMajor ? <span className="award-major-pill">Major</span> : null}
                  </Link>
                  <span className="plain-number text-xs">{appearance.year}</span>
                  <span className={isWinner ? "award-status-winner" : "award-status-secondary"}>{appearance.statusLabel}</span>
                  <span className="award-history-points plain-number" title={points ? `${formatPoints(points)} of this book's score` : appearanceWeight(appearance) ? "Already counted: each prize counts once per book" : "Adds no points"}>
                    {points ? `+${formatPoints(points)}` : "—"}
                  </span>
                  {appearance.sourceUrl ? (
                    <a
                      aria-label={`Open source for ${award?.name ?? "award record"}`}
                      className="focus-ring grid h-7 w-7 place-items-center text-[var(--muted)] transition hover:text-[var(--accent)]"
                      href={appearance.sourceUrl}
                      onClick={(event) => event.stopPropagation()}
                      rel="noreferrer"
                      target="_blank"
                      title="Source"
                    >
                      <ExternalLink size={14} />
                    </a>
                  ) : (
                    <span className="h-7 w-7" />
                  )}
                  <Link className="focus-ring grid h-7 w-7 place-items-center transition hover:text-[var(--accent)]" href={award ? `/awards/${award.slug}` : "#"} aria-label={`Open ${award?.name ?? "award"}`}>
                    <ChevronRight size={15} />
                  </Link>
                </div>
              );
            })}
          </div>
          {stats.score ? (
            <p className="mt-2.5 text-xs leading-5 muted">
              Score <span className="plain-number text-[var(--ink)]">{stats.score}</span>: the best result counts in full and each further one
              counts 0.6 of the one before. Each prize counts once.{" "}
              <Link className="underline decoration-[var(--line)] underline-offset-2 transition hover:text-[var(--accent)]" href="/methodology#ranking">How scoring works</Link>
            </p>
          ) : null}
        </div>

        <div className="book-drawer-section mt-7">
          <h3 className="font-[var(--font-mono)] text-xs uppercase tracking-[0.18em]">Quick actions</h3>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Link className="focus-ring inline-flex items-center justify-center gap-3 border hairline px-4 py-4 text-sm transition hover:bg-[var(--panel)]" href={`/books/${renderedBook.slug}`}>
              <FileText size={17} />
              Full record
            </Link>
            <LibraryLookupLink book={renderedBook} variant="drawer" />
            <button className="focus-ring inline-flex items-center justify-center gap-3 border hairline px-4 py-4 text-sm transition hover:bg-[var(--panel)]" onClick={copyCitation}>
              {citationCopied ? <Check size={17} /> : <Clipboard size={17} />}
              {citationCopied ? "Copied" : "Copy citation"}
            </button>
            <button className="focus-ring inline-flex items-center justify-center gap-3 border hairline px-4 py-4 text-sm transition hover:bg-[var(--panel)]" onClick={copyBookLink}>
              {linkCopied ? <Check size={17} /> : <Link2 size={17} />}
              {linkCopied ? "Link copied" : "Copy link"}
            </button>
          </div>
          <p className="mt-2 text-[0.68rem] leading-4 muted">
            Library lookup opens WorldCat. We don&apos;t request or receive your location.
          </p>
        </div>

        <div className="book-drawer-section mt-7 border-t hairline pt-5">
          <div className="flex items-center justify-end">
            <Link className="inline-flex items-center gap-2 text-sm transition hover:text-[var(--accent)]" href="/subjects">
              View all subjects
              <ChevronRight size={15} />
            </Link>
          </div>
          <div className="mt-4 grid gap-6 sm:grid-cols-2">
            <section>
              <h3 className="font-[var(--font-mono)] text-[0.66rem] uppercase tracking-[0.16em] muted">Subjects</h3>
              <div className="mt-3 flex flex-wrap gap-2">
                {renderedBook.subjects.map((subject, index) => <SubjectChip index={index} key={subject} subject={subject} />)}
              </div>
            </section>
            {renderedBook.topics.length ? (
              <section>
                <h3 className="font-[var(--font-mono)] text-[0.66rem] uppercase tracking-[0.16em] muted">Topics</h3>
                <div className="mt-3 flex flex-wrap gap-x-3 gap-y-2">
                  {renderedBook.topics.map((topic, index) => <TopicTag isPrimary={topic === renderedBook.primaryTopic || index === 0} key={topic} topic={topic} />)}
                </div>
              </section>
            ) : null}
          </div>

          {semanticProfile ? (
            <div className="mt-6 border-t hairline pt-5">
              <p className="font-[var(--font-mono)] text-[0.6rem] uppercase tracking-[0.12em] muted">
                Experimental · generated by GPT-5.6 Luna · may contain inaccuracies
              </p>
              <div className="mt-4 grid gap-6 sm:grid-cols-2">
                <DrawerEntityList entities={semanticProfile.centralFigures.map((figure) => figure.name)} linkToWikipedia />
                <DrawerEntityList entities={semanticProfile.centralPlaces.map((place) => place.name)} />
              </div>
            </div>
          ) : null}
          {wikipediaEvidence ? <WikipediaDrawerReference evidence={wikipediaEvidence} /> : null}
        </div>
      </aside>
    </div>
  );
}

function DrawerEntityList({ entities, linkToWikipedia = false }: { entities: string[]; linkToWikipedia?: boolean }) {
  return (
    <section>
      <h3 className="font-[var(--font-mono)] text-[0.66rem] uppercase tracking-[0.16em] muted">
        {linkToWikipedia ? "Central figures" : "Central places"}
      </h3>
      {entities.length ? (
        <ul className="mt-2 border-t hairline">
          {entities.map((entity) => (
            <li className="border-b hairline py-2 text-sm" key={entity}>
              {linkToWikipedia ? (
                <a
                  className="focus-ring inline-flex items-center gap-1.5 transition hover:text-[var(--accent)]"
                  href={wikipediaPersonUrl(entity)}
                  rel="noreferrer"
                  target="_blank"
                  title={`Find ${entity} on Wikipedia`}
                >
                  {entity}
                  <ExternalLink size={11} />
                </a>
              ) : entity}
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-sm muted">None confidently extracted.</p>}
    </section>
  );
}

function wikipediaPersonUrl(name: string) {
  return `https://en.wikipedia.org/wiki/Special:Search?search=${encodeURIComponent(name)}&go=Go`;
}

function WikipediaDrawerReference({ evidence }: { evidence: WikipediaBookEvidence }) {
  const excerpt = wikipediaExcerpt(evidence);
  return (
    <div className="mt-6 border-t hairline pt-5">
      <div className="wikipedia-reference wikipedia-reference-compact">
        <div className="flex items-center justify-between gap-4">
          <p className="font-[var(--font-mono)] text-[0.64rem] uppercase tracking-[0.18em] muted">Wikipedia</p>
          <a className="focus-ring inline-flex items-center gap-1.5 font-[var(--font-mono)] text-[0.64rem] uppercase tracking-[0.12em] muted transition hover:text-[var(--accent)]" href={evidence.url} rel="noreferrer" target="_blank">
            Article
            <ExternalLink size={11} />
          </a>
        </div>
        {excerpt ? <p className="wikipedia-reference-text mt-2">{excerpt}</p> : null}
        <p className="mt-2 text-[0.68rem] leading-4 muted">
          From <a className="book-detail-text-link" href={evidence.attribution.url} rel="noreferrer" target="_blank">{evidence.attribution.label}</a>.
        </p>
      </div>
    </div>
  );
}

function WikipediaMark() {
  return (
    <span className="wikipedia-action-mark" aria-hidden="true">
      W
    </span>
  );
}

function SubstackMark() {
  return (
    <span className="substack-action-mark" aria-hidden="true">
      S
    </span>
  );
}

function Metric({ detail, label, value }: { detail?: string; label: string; value: number }) {
  return (
    <div className="border-r hairline px-3 last:border-r-0">
      <p className="uppercase tracking-[0.16em] muted">{label}</p>
      <p className="plain-number mt-1.5 text-2xl text-[var(--ink)]">{value || "—"}</p>
      {detail ? <p className="mt-0.5 text-[0.65rem] muted">{detail}</p> : null}
    </div>
  );
}

function Meta({ label, value, missing }: { label: string; value: React.ReactNode; missing?: boolean }) {
  return (
    <div className="grid gap-1 border-b hairline py-2.5">
      <dt className="font-[var(--font-mono)] text-xs uppercase tracking-[0.14em] muted">{label}</dt>
      <dd className={missing ? "book-missing-value" : undefined}>{value}</dd>
    </div>
  );
}

function MiniCover({ title, author, href, thumbnailUrl }: { title: string; author: string; href: string; thumbnailUrl?: string }) {
  const [imageFailed, setImageFailed] = useState(false);
  if (thumbnailUrl && !imageFailed) {
    return (
      <Link className="book-cover-lift focus-ring block w-full sm:w-32" href={href} aria-label={`Open full record for ${title}`}>
        <CoverImg className="book-cover-surface aspect-[0.72] w-full border hairline object-cover" src={thumbnailUrl} alt={`Cover of ${title}`} onError={() => setImageFailed(true)} />
      </Link>
    );
  }
  return (
    <Link className="book-cover-lift focus-ring block w-full sm:w-32" href={href} aria-label={`Open full record for ${title}`}>
      <TypographicCover author={author} className="book-cover-surface" size="medium" title={title} />
    </Link>
  );
}

function SubjectChip({ subject, index }: { subject: string; index: number }) {
  const subjectSlug = rollupSubjectSlug(subject);
  return (
    <Link className={`subject-chip ${subjectChipClass(subject)} focus-ring rounded-full border hairline px-3 py-1 text-xs`} href={subjectSlug ? `/subjects/${subjectSlug}` : "/subjects"}>
      {rollupSubjectName(subject)}
    </Link>
  );
}

function TopicTag({ topic, isPrimary }: { topic: string; isPrimary?: boolean }) {
  return (
    <Link className={`topic-tag focus-ring ${isPrimary ? "topic-tag-primary" : ""}`} href={`/books?topic=${encodeURIComponent(topic)}`}>
      {topic}
    </Link>
  );
}

function subjectChipClass(subject: string) {
  const normalized = subject.toLowerCase();
  if (normalized.includes("american history") || normalized.includes("world history") || normalized === "history") return "subject-chip-brick";
  if (normalized.includes("travel")) return "subject-chip-teal";
  if (normalized.includes("biography") || normalized.includes("memoir")) return "subject-chip-plum";
  if (normalized.includes("politics") || normalized.includes("journalism")) return "subject-chip-indigo";
  if (normalized.includes("society") || normalized.includes("race") || normalized.includes("gender") || normalized.includes("religion")) return "subject-chip-olive";
  if (normalized.includes("science") || normalized.includes("medicine") || normalized.includes("technology") || normalized.includes("nature")) return "subject-chip-slate";
  if (normalized.includes("business") || normalized.includes("arts") || normalized.includes("sports")) return "subject-chip-ochre";
  if (normalized.includes("war") || normalized.includes("crime") || normalized.includes("justice")) return "subject-chip-forest";
  return "subject-chip-teal";
}

function formatCitation(book: Book, publisher?: string) {
  const authors = book.authors.map((author) => author.name).join(", ");
  const year = book.publicationYear ? ` (${book.publicationYear}).` : ".";
  const publisherText = publisher ? ` ${publisher}.` : "";
  return `${authors}.${year} ${book.title}.${publisherText}`.replace(/\s+/g, " ").trim();
}

function makeSummaryPreview(summary: string) {
  const cleaned = summary.replace(/\s+/g, " ").trim();
  if (cleaned.length <= 230) return cleaned;
  const clipped = cleaned.slice(0, 230);
  const sentenceBreak = Math.max(clipped.lastIndexOf(". "), clipped.lastIndexOf("! "), clipped.lastIndexOf("? "));
  if (sentenceBreak > 120) return `${clipped.slice(0, sentenceBreak + 1)}`;
  return `${clipped.replace(/[,;:\s]+$/, "")}...`;
}

function wikipediaExcerpt(evidence: WikipediaBookEvidence) {
  if (!evidence.extract) return undefined;
  const words = evidence.extract.replace(/\s+/g, " ").trim().split(/\s+/);
  return words.slice(0, 58).join(" ") + (words.length > 58 ? "..." : "");
}

function appearanceWeight(appearance: BookDrawerAppearance) {
  return recognitionWeight(appearance.status, appearance.award?.awardType === "major_award");
}

/** Points with one decimal below 10, e.g. "10", "6", "3.6", "0.4". */
function formatPoints(value: number) {
  if (value >= 9.95) return String(Math.round(value));
  if (value < 0.05) return "<0.1";
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

// Highest-scoring results first, so the list reads in the order the score counts them.
function sortAwardAppearances(appearances: BookDrawerAppearance[]) {
  return [...appearances].sort((a, b) => {
    const weightDelta = appearanceWeight(b) - appearanceWeight(a);
    if (weightDelta) return weightDelta;
    const awardA = a.award;
    const awardB = b.award;
    const winnerDelta = Number(isWinningStatus(b.status)) - Number(isWinningStatus(a.status));
    if (winnerDelta) return winnerDelta;
    const majorDelta = Number(awardB?.awardType === "major_award") - Number(awardA?.awardType === "major_award");
    if (majorDelta) return majorDelta;
    return b.year - a.year || a.statusRank - b.statusRank || (awardA?.name ?? "").localeCompare(awardB?.name ?? "");
  });
}

function isWinningStatus(status: BookDrawerAppearance["status"]) {
  return status === "winner" || status === "co_winner";
}

function metadataValue(primary: string | undefined, fallback: string | undefined, missing: string) {
  if (primary) return primary;
  if (!fallback) return missing;
  return (
    <span className="metadata-fallback">
      {fallback}
      <span className="metadata-source">Wiki</span>
    </span>
  );
}
