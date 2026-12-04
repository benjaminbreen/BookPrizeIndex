"use client";

import { WinsCount, WinsSummary } from "@/components/wins-count";
import { SemanticLoadingState } from "@/components/semantic-loading-state";
import { CoverImg } from "@/components/cover-image";
import Link from "next/link";
import { CornerDownLeft, Search, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import type React from "react";
import { AuthorLinks } from "@/components/author-links";
import { BrowseTrailWriter } from "@/components/browse-trail-writer";
import { BookDrawer } from "@/components/book-drawer";
import { BookHeadline } from "@/components/book-headline";
import { bookHeadline } from "@/lib/browse-ranking";
import { SemanticListActions } from "@/components/semantic-list-actions";
import { SharePageButton } from "@/components/share-page-button";
import { EntityMetricGrid, SearchModeSelect } from "@/components/ui/design-primitives";
import { useSemanticBookSearch } from "@/components/use-semantic-book-search";
import type { BrowseBookRow } from "@/lib/browse-types";
import type { SemanticListDraft } from "@/lib/semantic-list";
import type { SubjectSummary } from "@/lib/types";

type BookSortKey = "score" | "year" | "title" | "author" | "wins" | "lists" | "imprint" | "publisher" | "subject";
type AwardOption = { id: string; name: string; shortName?: string };
type RelatedSubjectOption = { id: string; slug: string; name: string };
type SubjectSubdivisionOption = { label: string; subject: string };

const PAGE_SIZE = 50;

export function SubjectDetail({
  awardOptions,
  books,
  relatedSubjects,
  subdivisions = [],
  subject,
}: {
  awardOptions: AwardOption[];
  books: BrowseBookRow[];
  relatedSubjects: RelatedSubjectOption[];
  subdivisions?: SubjectSubdivisionOption[];
  subject: SubjectSummary;
}) {
  const [query, setQuery] = useState("");
  const [semanticQuery, setSemanticQuery] = useState("");
  const [sortKey, setSortKey] = useState<BookSortKey>("score");
  const [mode, setMode] = useState<"keyword" | "semantic">("semantic");
  const [activeBookId, setActiveBookId] = useState<string | null>(null);
  const [activeSubdivision, setActiveSubdivision] = useState("");
  const [topicFilter, setTopicFilter] = useState("");
  const listPanelRef = useRef<HTMLDivElement>(null);
  const activeQuery = mode === "semantic" ? semanticQuery : query;
  const visibleBooks = useMemo(
    () => activeSubdivision ? books.filter((book) => book.primarySubject === activeSubdivision) : books,
    [activeSubdivision, books],
  );
  // The topic filter narrows the list only; the page's figures and side panels describe the whole subject view.
  const listBooks = useMemo(
    () => topicFilter ? visibleBooks.filter((book) => book.primaryTopic === topicFilter || book.topics.includes(topicFilter)) : visibleBooks,
    [topicFilter, visibleBooks],
  );
  // The number of rows shown resets whenever the list itself changes.
  const listKey = [mode, activeQuery.trim(), sortKey, topicFilter, activeSubdivision].join("|");
  const [rowLimit, setRowLimit] = useState({ key: listKey, limit: PAGE_SIZE });
  const limit = rowLimit.key === listKey ? rowLimit.limit : PAGE_SIZE;
  const semanticCandidateBookIds = useMemo(() => listBooks.map((book) => book.id), [listBooks]);
  const awardsById = useMemo(() => new Map(awardOptions.map((award) => [award.id, award])), [awardOptions]);

  const semanticSearch = useSemanticBookSearch({
    candidateBookIds: semanticCandidateBookIds,
    enabled: mode === "semantic",
    limit: 80,
    query: semanticQuery,
  });
  const semanticResultByBookId = useMemo(() => new Map(semanticSearch.results.map((result, index) => [result.bookId, index])), [semanticSearch.results]);
  const matchingRows = useMemo(() => {
    const trimmedQuery = activeQuery.trim();
    const hasCurrentSemanticResponse = mode === "semantic" && trimmedQuery.length >= 3 && semanticSearch.query === trimmedQuery && !semanticSearch.loading && Boolean(semanticSearch.diagnostics);
    if (hasCurrentSemanticResponse && semanticSearch.results.length) {
      return listBooks
        .filter((book) => semanticResultByBookId.has(book.id))
        .sort((a, b) => (semanticResultByBookId.get(a.id) ?? 0) - (semanticResultByBookId.get(b.id) ?? 0));
    }
    if (hasCurrentSemanticResponse && !semanticSearch.error) return [];
    return sortBookRows(filterBookRowsByQuery(listBooks, activeQuery), sortKey);
  }, [activeQuery, listBooks, mode, semanticResultByBookId, semanticSearch.diagnostics, semanticSearch.error, semanticSearch.loading, semanticSearch.query, semanticSearch.results.length, sortKey]);
  const rows = useMemo(() => matchingRows.slice(0, limit), [limit, matchingRows]);
  const remainingRows = matchingRows.length - rows.length;
  const listIsNarrowed = Boolean(topicFilter || activeQuery.trim());
  const years = visibleBooks.map((book) => book.firstRecognitionYear).filter((year): year is number => Boolean(year));
  const yearRange = years.length ? `${Math.min(...years)}-${Math.max(...years)}` : "Unknown";
  const uniqueImprints = new Set(visibleBooks.map((book) => book.imprintId).filter(Boolean));
  const topicMix = topTopicCounts(visibleBooks, subject.name);
  const topAwards = topCounts(visibleBooks.flatMap((book) => book.awardIds.map((awardId) => awardsById.get(awardId)?.shortName ?? awardsById.get(awardId)?.name ?? "")));
  const topImprints = topCounts(visibleBooks.map((book) => book.imprint ?? ""));
  const semanticActive = mode === "semantic" && semanticQuery.trim().length >= 3;
  const hasPendingSemanticQuery = mode === "semantic" && query.trim() !== semanticQuery.trim();
  const semanticSearchPending = semanticActive && (semanticSearch.loading || semanticSearch.query !== semanticQuery.trim());
  const activeSubdivisionLabel = subdivisions.find((item) => item.subject === activeSubdivision)?.label;
  const contextLine = `${subject.name}${activeSubdivisionLabel ? ` · ${activeSubdivisionLabel}` : ""} · ${semanticActive ? "Sorted by meaning match" : `Sorted by ${subjectSortLabel(sortKey).toLowerCase()}`} · Showing ${rows.length.toLocaleString()} of ${matchingRows.length.toLocaleString()} books${topicFilter ? ` · Topic: ${topicFilter}` : ""}${activeQuery.trim() ? ` · Search: ${activeQuery.trim()}` : ""}`;
  const activeBookIndex = activeBookId ? rows.findIndex((book) => book.id === activeBookId) : -1;

  function chooseSubdivision(subdivision: string) {
    setActiveSubdivision(subdivision);
    setTopicFilter("");
  }

  function chooseTopic(topic: string) {
    setTopicFilter((current) => (current === topic ? "" : topic));
    // On narrow screens the topic panel sits below the list, so bring the list back into view.
    const panel = listPanelRef.current;
    if (panel && panel.getBoundingClientRect().top < parseFloat(getComputedStyle(panel).scrollMarginTop)) {
      const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      panel.scrollIntoView({ behavior: reduceMotion ? "auto" : "smooth", block: "start" });
    }
  }

  function openBookFromLink(event: React.MouseEvent<HTMLAnchorElement>, book: BrowseBookRow) {
    event.stopPropagation();
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    setActiveBookId(book.id);
  }
  const semanticConceptLine = semanticActive && semanticSearch.interpretation
    ? [
        semanticSearch.interpretation.concepts.slice(0, 4).join(", "),
        semanticSearch.interpretation.eras.slice(0, 2).join(", "),
        semanticSearch.interpretation.subjects.slice(0, 3).join(", "),
      ].filter(Boolean).join(" · ")
    : "";
  const semanticReady = semanticActive
    && !semanticSearchPending
    && semanticSearch.query === semanticQuery.trim()
    && Boolean(semanticSearch.diagnostics)
    && semanticSearch.results.length > 0;
  const semanticListDraft: SemanticListDraft | null = semanticReady
    ? {
        diagnostics: {
          candidateBookCount: semanticSearch.diagnostics?.candidateBookCount,
          embeddingModel: semanticSearch.diagnostics?.embeddingModel,
          indexGeneratedAt: semanticSearch.diagnostics?.indexGeneratedAt,
          interpretationModel: semanticSearch.diagnostics?.interpretationModel,
          queryExpansionModel: semanticSearch.diagnostics?.queryExpansionModel,
          resultCount: semanticSearch.diagnostics?.resultCount,
          usedModelInterpretation: semanticSearch.diagnostics?.usedModelInterpretation,
        },
        filters: {
          region: "all",
          subject: activeSubdivision || subject.name,
        },
        interpretation: semanticSearch.interpretation,
        query: semanticQuery,
        results: semanticSearch.results.map((result) => ({ bookId: result.bookId, score: result.score })),
      }
    : null;

  return (
    <>
    <BrowseTrailWriter label="this subject" slugs={rows.map((book) => book.slug)} />
    <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <section className="grid gap-6 lg:grid-cols-[1fr_0.5fr] lg:items-center">
        <div>
          <p className="font-[var(--font-mono)] text-xs uppercase tracking-[0.18em] muted">Subject</p>
          <h1 className="mt-3 text-4xl font-light leading-tight sm:text-5xl">{subject.name}</h1>
          <p className="mt-4 max-w-2xl text-base leading-7 muted sm:text-lg sm:leading-8">{subjectDeck(subject.name)}</p>
          <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
            <p className="font-[var(--font-mono)] text-xs muted">{contextLine}</p>
            <SharePageButton
              className="share-page-button focus-ring touch-target inline-flex items-center gap-2 border hairline px-3 py-1.5 text-xs transition"
              title={`${subject.name} / The Book Prize Index`}
            />
          </div>
        </div>
        <EntityMetricGrid
          className="subject-hero-metrics lg:justify-self-end"
          items={[
            { value: visibleBooks.length, label: "Books" },
            { value: uniqueImprints.size, label: "Imprints" },
            { value: yearRange, label: "Year range" },
          ]}
        />
      </section>

      {subdivisions.length ? (
        <section className="filter-toolbar mt-5 flex flex-wrap items-center gap-3 border-y hairline px-1 py-2">
          <span className="filter-label">History</span>
          <div className="segmented-control">
            <button
              className={`segment-button focus-ring ${activeSubdivision === "" ? "segment-button-active" : ""}`}
              onClick={() => chooseSubdivision("")}
              type="button"
            >
              All
            </button>
            {subdivisions.map((item) => (
              <button
                className={`segment-button focus-ring ${activeSubdivision === item.subject ? "segment-button-active" : ""}`}
                key={item.subject}
                onClick={() => chooseSubdivision(item.subject)}
                type="button"
              >
                {item.label}
              </button>
            ))}
          </div>
        </section>
      ) : null}

      <section className={`filter-toolbar border-y hairline px-1 py-2 ${subdivisions.length ? "mt-2" : "mt-5"}`}>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 lg:grid-cols-[minmax(20rem,0.78fr)_auto_minmax(12rem,15rem)_auto]">
          <div className="subjects-search subject-detail-search focus-within:border-[var(--ink)] max-lg:col-span-2">
            <Search size={18} className="muted" />
            <input
              className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-[var(--muted)]"
              maxLength={600}
              placeholder={`Search within ${subject.name}...`}
              value={query}
              onChange={(event) => {
                const nextQuery = event.target.value;
                setQuery(nextQuery);
                if (mode === "semantic" && !nextQuery.trim()) setSemanticQuery("");
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && mode === "semantic") {
                  event.preventDefault();
                  setSemanticQuery(query.trim());
                }
              }}
            />
            {mode === "semantic" && query.trim() ? (
              <button
                aria-label="Run meaning search"
                className={`semantic-submit focus-ring inline-flex h-8 shrink-0 items-center gap-2 rounded-full px-3 text-xs ${hasPendingSemanticQuery ? "semantic-submit-ready" : ""}`}
                disabled={!query.trim() || !hasPendingSemanticQuery}
                onClick={() => setSemanticQuery(query.trim())}
                type="button"
              >
                Enter
                <CornerDownLeft size={13} />
              </button>
            ) : null}
          </div>
          <div className="hidden flex-wrap gap-1.5 font-[var(--font-mono)] text-xs xl:flex">
            {(["score", "wins", "year"] as BookSortKey[]).map((key) => (
              <button
                className={`filter-chip focus-ring px-3 py-1.5 ${sortKey === key ? "segment-button-active" : ""}`}
                key={key}
                onClick={() => setSortKey(key)}
                type="button"
              >
                {key === "score" ? "Relevance" : key === "wins" ? "Wins" : "Newest"}
              </button>
            ))}
          </div>
          <label className="filter-group flex-nowrap font-[var(--font-mono)] text-xs">
            <span className="filter-label">Sort</span>
            <select
              className="filter-select focus-ring min-w-0 flex-1 font-sans normal-case tracking-normal"
              onChange={(event) => setSortKey(event.target.value as BookSortKey)}
              value={sortKey}
            >
              {(["score", "wins", "lists", "year", "title", "publisher"] as BookSortKey[]).map((key) => (
                <option key={key} value={key}>{key === "score" ? "Relevance" : subjectSortLabel(key)}</option>
              ))}
            </select>
          </label>
          <SearchModeSelect
            className="semantic-mode-select justify-self-end"
            onChange={(nextMode) => {
              if (nextMode === "semantic") setSemanticQuery("");
              setMode(nextMode);
            }}
            value={mode}
          />
        </div>
        {semanticActive || (hasPendingSemanticQuery && query.trim()) ? (
          <div className="mt-2 flex flex-wrap items-end justify-between gap-2 px-1">
            <p className="grid gap-1 font-[var(--font-mono)] text-xs muted">
              {hasPendingSemanticQuery && query.trim() ? <span>Press Enter to search this phrase.</span> : null}
              {semanticConceptLine ? <span className="text-[var(--ink)]">Interpreted as {semanticConceptLine}</span> : null}
              {semanticSearch.error ? <span className="text-[var(--accent)]">{semanticSearch.error} Showing keyword fallback.</span> : null}
              {semanticSearch.warning ? <span>{semanticSearch.warning}</span> : null}
            </p>
            {semanticListDraft ? <div className="flex gap-2"><SemanticListActions draft={semanticListDraft} /></div> : null}
          </div>
        ) : null}
      </section>

      <section className="mt-5 grid gap-6 lg:grid-cols-[1fr_0.5fr] lg:items-start">
        <div className="scroll-mt-28 overflow-hidden rounded-[2px] border hairline panel" ref={listPanelRef}>
          {topicFilter ? (
            <div className="subject-topic-filter flex items-center justify-between gap-3 border-b hairline py-1 pl-4 pr-1 text-sm">
              <p className="min-w-0 truncate">
                <span className="filter-label mr-2">Topic</span>
                <span className="font-medium">{topicFilter}</span>
              </p>
              <div className="flex shrink-0 items-center">
                <Link className="touch-target inline-flex items-center px-2 text-xs muted transition hover:text-[var(--accent)]" href={`/topics/${slugify(topicFilter)}`}>
                  Topic page ›
                </Link>
                <button
                  aria-label={`Clear topic filter: ${topicFilter}`}
                  className="touch-target focus-ring inline-flex w-11 items-center justify-center muted transition hover:text-[var(--accent)]"
                  onClick={() => setTopicFilter("")}
                  type="button"
                >
                  <X aria-hidden="true" size={16} strokeWidth={1.75} />
                </button>
              </div>
            </div>
          ) : null}
          {semanticSearchPending ? (
            <SemanticLoadingState candidateCount={listBooks.length} query={semanticQuery} />
          ) : null}
          {rows.length ? (
            <>
              <div className="grid md:hidden">
                {rows.map((book) => {
                  const imprint = book.imprint ?? "";
                  const publisher = book.publisher ?? "";
                  const firstTopic = topicFilter && book.topics.includes(topicFilter) ? topicFilter : book.primaryTopic ?? book.topics[0];
                  const otherTopicCount = Math.max(book.topics.length - 1, 0);
                  return (
                    <div
                      className="book-mobile-card book-mobile-card-compact fade-up block w-full cursor-pointer border-b hairline px-4 py-3 text-left text-sm transition last:border-b-0 hover:bg-[var(--accent-soft)]"
                      key={book.id}
                      onClick={() => setActiveBookId(book.id)}
                      onKeyDown={(event) => {
                        if ((event.target as HTMLElement).closest("a, button")) return;
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setActiveBookId(book.id);
                        }
                      }}
                      role="button"
                      tabIndex={0}
                    >
                      <div className="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-3.5">
                        <span className="row-span-2 pt-0.5">
                          <SubjectBookCover book={book} size="large" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-start justify-between gap-3">
                            <Link
                              className="book-mobile-title focus-ring rounded-sm text-base font-medium leading-snug transition hover:text-[var(--accent)]"
                              href={`/books/${book.slug}`}
                              onClick={(event) => openBookFromLink(event, book)}
                              title={book.title}
                            >
                              {book.title}
                            </Link>
                            <span className="plain-number shrink-0 pt-0.5 font-[var(--font-mono)] text-xs muted">{book.publicationYear ?? ""}</span>
                          </div>
                          <AuthorLinks authors={book.authors} className="mt-0.5 text-sm leading-5 muted" />
                          <BookHeadline className="mt-1" headline={bookHeadline(book, "all")} />
                          <div className="mt-0.5 flex min-w-0 items-baseline gap-x-2 font-[var(--font-mono)] text-[0.7rem] muted">
                            {book.wins > 0 ? (
                              <WinsSummary majorWins={book.majorWins} wins={book.wins} />
                            ) : null}
                            {book.lists > 0 ? (
                              <span className="shrink-0"><span className="plain-number text-[var(--ink)]">{book.lists}</span> {book.lists === 1 ? "list" : "lists"}</span>
                            ) : null}
                            {imprint || publisher ? <span className="min-w-0 truncate font-sans text-xs">· {imprint || publisher}</span> : null}
                          </div>
                        </div>
                        {firstTopic ? (
                          <div className="col-start-2 mt-1.5 flex min-w-0 items-center gap-x-2 overflow-hidden">
                            <button
                              aria-pressed={topicFilter === firstTopic}
                              className={`subject-topic-button topic-tag topic-tag-compact focus-ring min-w-0 ${topicFilter === firstTopic ? "topic-tag-primary" : ""}`}
                              onClick={(event) => {
                                event.stopPropagation();
                                chooseTopic(firstTopic);
                              }}
                              title={topicFilter === firstTopic ? `Show all topics` : `Show only ${firstTopic}`}
                              type="button"
                            >
                              <span className="min-w-0 truncate">{firstTopic}</span>
                            </button>
                            {otherTopicCount > 0 ? <span className="plain-number shrink-0 text-[0.58rem] text-[var(--muted)]">+{otherTopicCount}</span> : null}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="w-full min-w-[760px] border-collapse text-left">
                  <thead className="font-[var(--font-mono)] text-[0.68rem] uppercase tracking-[0.12em] muted">
                    <tr className="border-b hairline">
                      <th className="px-4 py-3 font-normal">Year</th>
                      <th className="px-4 py-3 font-normal">Title</th>
                      <th className="px-4 py-3 font-normal">Author</th>
                      <th className="px-4 py-3 font-normal">Wins</th>
                      <th className="px-4 py-3 font-normal">Lists</th>
                      <th className="px-4 py-3 font-normal">Imprint</th>
                      <th className="px-4 py-3 font-normal" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((book) => {
                      const imprint = book.imprint ?? "";
                      const publisher = book.publisher ?? "";
                      return (
                        <tr
                          className="book-table-row fade-up cursor-pointer border-b hairline text-sm transition hover:bg-[var(--accent-soft)]"
                          key={book.id}
                          onClick={() => setActiveBookId(book.id)}
                          onKeyDown={(event) => {
                            if ((event.target as HTMLElement).closest("a, button")) return;
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              setActiveBookId(book.id);
                            }
                          }}
                          role="button"
                          tabIndex={0}
                        >
                          <td className="plain-number px-4 py-3 text-xs">{book.publicationYear}</td>
                          <td className="px-4 py-3">
                            <Link
                              className="focus-ring grid w-full grid-cols-[2rem_minmax(0,1fr)] items-center gap-3 text-left text-base transition hover:text-[var(--accent)]"
                              href={`/books/${book.slug}`}
                              onClick={(event) => openBookFromLink(event, book)}
                              title={book.title}
                            >
                              <SubjectBookCover book={book} />
                              <span className="block min-w-0">
                                <span className="line-clamp-2">{book.title}</span>
                                <BookHeadline className="mt-0.5" headline={bookHeadline(book, "all")} />
                              </span>
                            </Link>
                          </td>
                          <td className="px-4 py-3"><AuthorLinks authors={book.authors} /></td>
                          <td className="plain-number px-4 py-3 text-xs"><WinsCount majorWins={book.majorWins} wins={book.wins} /></td>
                          <td className="plain-number px-4 py-3 text-xs">{book.lists}</td>
                          <td className={`px-4 py-3 ${imprint || publisher ? "" : "book-missing-value"}`}>{imprint || publisher || "Not yet sourced"}</td>
                          <td className="px-4 py-3" aria-hidden="true" />
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <div className="px-4 py-14 text-center">
              <p className="text-lg">No books match this subject view.</p>
              <p className="mt-2 text-sm muted">Try a broader search or switch back to keyword mode.</p>
            </div>
          )}
          <div className="flex flex-col gap-2 border-t hairline px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
            <p>
              {rows.length ? (
                <>Showing <span className="plain-number">1-{rows.length}</span> of <span className="plain-number">{matchingRows.length}</span> {listIsNarrowed ? "matching books" : "books"}</>
              ) : (
                <>No matching books out of <span className="plain-number">{listBooks.length}</span></>
              )}
            </p>
            {remainingRows > 0 ? (
              <button
                className="touch-target focus-ring inline-flex items-center justify-center border hairline px-4 py-2 text-sm transition hover:bg-[var(--accent-soft)] sm:order-last"
                onClick={() => setRowLimit({ key: listKey, limit: limit + PAGE_SIZE })}
                type="button"
              >
                Show <span className="plain-number mx-1">{Math.min(PAGE_SIZE, remainingRows)}</span> more
              </button>
            ) : null}
            <p className="muted sm:ml-auto">
              {semanticActive ? "Sorted by meaning match" : `Sorted by ${subjectSortLabel(sortKey).toLowerCase()}`}
              {!listIsNarrowed && remainingRows > 0 ? (
                <>
                  <span className="px-2">·</span>
                  <Link className="transition hover:text-[var(--accent)]" href={`/books?q=${encodeURIComponent(subject.name)}`}>View all in Books</Link>
                </>
              ) : null}
            </p>
          </div>
        </div>

        <aside className="grid content-start gap-4">
          <Panel title="Related subjects">
            <div className="flex flex-wrap gap-2">
              {relatedSubjects.map((item) => (
                <Link className="border hairline px-3 py-2 text-sm transition hover:bg-[var(--accent-soft)]" href={`/subjects/${item.slug}`} key={item.id}>
                  {item.name}
                </Link>
              ))}
            </div>
          </Panel>

          <Panel title="Topic mix">
            <div className="grid gap-3">
              {topicMix.map((row, index) => (
                <DistributionRow
                  active={topicFilter === row.label}
                  colorIndex={index}
                  dimmed={Boolean(topicFilter) && topicFilter !== row.label}
                  key={row.label}
                  onSelect={chooseTopic}
                  {...row}
                  total={visibleBooks.length}
                />
              ))}
            </div>
          </Panel>

          <div className="grid gap-px overflow-hidden border hairline bg-[var(--line)] sm:grid-cols-2 lg:grid-cols-2">
            <MiniPanel title="Top awards in this subject" rows={topAwards} footer="View all awards" href="/awards" />
            <MiniPanel title="Top imprints in this subject" rows={topImprints} footer="View all imprints" href="/imprints" />
          </div>
        </aside>
      </section>
    </main>
    <BookDrawer
      bookId={activeBookId}
      currentLabel={activeBookId && activeBookIndex >= 0 ? `${activeBookIndex + 1} of ${rows.length}` : undefined}
      onClose={() => setActiveBookId(null)}
      onNext={activeBookIndex >= 0 && activeBookIndex < rows.length - 1 ? () => setActiveBookId(rows[activeBookIndex + 1].id) : undefined}
      onPrevious={activeBookIndex > 0 ? () => setActiveBookId(rows[activeBookIndex - 1].id) : undefined}
    />
    </>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border hairline panel p-5">
      <h2 className="font-[var(--font-mono)] text-xs uppercase tracking-[0.18em] muted">{title}</h2>
      <div className="mt-4">{children}</div>
    </div>
  );
}

function MiniPanel({ title, rows, footer, href }: { title: string; rows: { label: string; value: number }[]; footer: string; href: string }) {
  return (
    <div className="bg-[var(--paper)] p-5">
      <h3 className="font-[var(--font-mono)] text-xs uppercase tracking-[0.18em] muted">{title}</h3>
      <div className="mt-4 grid gap-2 text-sm">
        {rows.slice(0, 5).map((row) => (
          <div className="grid grid-cols-[1fr_auto] gap-4" key={row.label}>
            <span>{row.label}</span>
            <span className="plain-number text-xs">{row.value}</span>
          </div>
        ))}
      </div>
      <Link className="mt-5 block text-sm transition hover:text-[var(--accent)]" href={href}>{footer} ›</Link>
    </div>
  );
}

function DistributionRow({
  active,
  colorIndex,
  dimmed,
  label,
  onSelect,
  total,
  value,
}: {
  active: boolean;
  colorIndex: number;
  dimmed: boolean;
  label: string;
  onSelect: (label: string) => void;
  total: number;
  value: number;
}) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  return (
    <button
      aria-pressed={active}
      className={`topic-mix-row topic-mix-color-${colorIndex % 8} focus-ring ${active ? "topic-mix-row-active" : ""} ${dimmed ? "topic-mix-row-dimmed" : ""}`}
      onClick={() => onSelect(label)}
      style={{ "--topic-mix-pct": `${pct}%`, "--topic-mix-delay": `${Math.min(colorIndex * 42, 260)}ms` } as React.CSSProperties}
      title={active ? "Show all topics" : `Show only ${label}`}
      type="button"
    >
      <span className="topic-mix-label">{label}</span>
      <span className="topic-mix-track"><span className="topic-mix-fill" /></span>
      <span className="plain-number topic-mix-value">{value} ({pct}%)</span>
    </button>
  );
}

function slugify(input: string) {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function topCounts(values: string[], limit = 5) {
  const counts = new Map<string, number>();
  for (const value of values.filter(Boolean)) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts.entries()]
    .map(([label, value]) => ({ label, value }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label))
    .slice(0, limit);
}

function SubjectBookCover({ book, size = "standard" }: { book: BrowseBookRow; size?: "standard" | "large" }) {
  const [imageFailed, setImageFailed] = useState(false);
  const sizeClass = size === "large" ? " subject-book-cover-large" : "";
  if (book.thumbnailUrl && !imageFailed) {
    return (
      <span className={`subject-book-cover${sizeClass}`} aria-hidden="true">
        <CoverImg loading="lazy" decoding="async" src={book.thumbnailUrl} onError={() => setImageFailed(true)} />
      </span>
    );
  }
  return (
    <span className={`subject-book-cover subject-book-cover-placeholder${sizeClass}`} aria-hidden="true">
      {book.title.charAt(0)}
    </span>
  );
}

function subjectSortLabel(sortKey: BookSortKey) {
  if (sortKey === "score") return "Award activity";
  if (sortKey === "wins") return "Most wins";
  if (sortKey === "lists") return "Most lists";
  if (sortKey === "year") return "Newest year";
  if (sortKey === "title") return "Title A-Z";
  if (sortKey === "author") return "Author A-Z";
  if (sortKey === "publisher") return "Publisher A-Z";
  if (sortKey === "imprint") return "Imprint A-Z";
  return "Subject A-Z";
}

function topTopicCounts(books: BrowseBookRow[], subjectName: string) {
  const genericTopics = new Set(["Biography & Public Lives", "Regional & Local History", "Empire & Colonialism", "Essays & Cultural Criticism"]);
  const preferredBySubject: Record<string, Set<string>> = {
    Biography: new Set([
      "Political Biography",
      "Presidential Biography",
      "Military Biography",
      "Literary Biography",
      "Artistic Biography",
      "Scientific Biography",
      "Business Biography",
      "Religious Biography",
      "Sports Biography",
      "Activist Biography",
      "Family Biography",
      "Group Biography",
      "Intellectual Biography",
      "Black History & Culture",
      "Civil Rights & Racial Justice",
      "Slavery & Emancipation",
      "American Civil War",
      "World War II",
      "Vietnam War",
      "Cold War & Nuclear Politics",
    ]),
  };
  const preferred = preferredBySubject[subjectName];
  const topicForBook = (book: BrowseBookRow) => {
    const topics = book.topics ?? [];
    return topics.find((topic) => preferred?.has(topic)) ?? topics.find((topic) => !genericTopics.has(topic)) ?? book.primaryTopic ?? "";
  };
  return topCounts(books.map(topicForBook), 10);
}

function filterBookRowsByQuery(books: BrowseBookRow[], query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return books;
  const terms = normalized.split(/\s+/).filter(Boolean);
  return books.filter((book) => terms.every((term) => book.searchText.includes(term)));
}

function sortBookRows(books: BrowseBookRow[], sortKey: BookSortKey) {
  return [...books].sort((a, b) => {
    if (sortKey === "score") return b.score - a.score || b.wins - a.wins || b.lists - a.lists || a.title.localeCompare(b.title);
    if (sortKey === "wins") return b.wins - a.wins || a.title.localeCompare(b.title);
    if (sortKey === "lists") return b.lists - a.lists || a.title.localeCompare(b.title);
    if (sortKey === "year") return (b.publicationYear ?? b.firstRecognitionYear ?? 0) - (a.publicationYear ?? a.firstRecognitionYear ?? 0) || a.title.localeCompare(b.title);
    if (sortKey === "title") return a.title.localeCompare(b.title);
    if (sortKey === "author") return a.author.localeCompare(b.author) || a.title.localeCompare(b.title);
    if (sortKey === "publisher") return (a.publisher ?? "").localeCompare(b.publisher ?? "") || a.title.localeCompare(b.title);
    if (sortKey === "imprint") return (a.imprint ?? "").localeCompare(b.imprint ?? "") || a.title.localeCompare(b.title);
    return (a.primarySubject ?? "").localeCompare(b.primarySubject ?? "") || a.title.localeCompare(b.title);
  });
}

function subjectDeck(name: string) {
  if (name.toLowerCase() === "history") {
    return "Award-recognized history across the United States, the wider world, and transnational or general historical subjects.";
  }
  if (name.toLowerCase() === "american history") {
    return "Award-recognized works that explore the history of the United States, its people, institutions, politics, and social movements from the colonial era to the present.";
  }
  return `Award-recognized works classified under ${name.toLowerCase()}, with sortable prize results, imprints, and related subjects.`;
}
