"use client";

import { useBookTypeChoice } from "@/components/use-book-type-choice";
import { CoverImg } from "@/components/cover-image";
import Link from "next/link";
import { ALTERNATE_REASONING_MODEL, DEFAULT_REASONING_MODEL, llmDisplayName } from "@/lib/llm-models";
import { useRouter } from "next/navigation";
import { ArrowRight, ChevronDown, ChevronUp, ChevronsUpDown, CornerDownLeft, Filter, Search, X } from "lucide-react";
import { useMemo, useState } from "react";
import { AuthorLinks } from "@/components/author-links";
import { BrowseTrailWriter } from "@/components/browse-trail-writer";
import { RecentWinnersShelf } from "@/components/recent-winners-shelf";
import { SurpriseMeButton } from "@/components/surprise-me-button";
import type { SearchMode } from "@/components/ui/design-primitives";
import { useAwardRegion } from "@/components/use-award-region";
import { type AwardRegionFilter, regionLabel } from "@/lib/award-region";
import { bookTypeLabel, matchesBookTypeFilter } from "@/lib/book-type";
import { bookRecognition, compareBrowseBookRecognition } from "@/lib/browse-ranking";
import type { BrowseData, BrowseLinkRow, RecentWinner } from "@/lib/browse-types";
import type { SemanticQueryExpansionModel } from "@/lib/semantic-search";

type SortKey = "score" | "year" | "title" | "author" | "wins" | "lists" | "imprint" | "publisher";
type SortDirection = "asc" | "desc";
type HomeBookTypeFilter = "all" | "fiction" | "nonfiction";
type RankedSubjectFilter = "all" | "fiction" | "biography" | "history" | "science" | "politics";

export type HomeBookRow = Pick<
  BrowseData["books"][number],
  | "id"
  | "slug"
  | "title"
  | "author"
  | "authors"
  | "publicationYear"
  | "firstRecognitionYear"
  | "publisher"
  | "imprint"
  | "thumbnailUrl"
  | "bookType"
  | "bookTypes"
  | "subjects"
  | "awardIds"
  | "wins"
  | "lists"
  | "score"
  | "majorWins"
  | "majorShortlists"
  | "normalShortlists"
  | "majorLonglists"
  | "normalLonglists"
  | "recognitionByRegion"
  | "searchText"
>;

export type HomeBrowseData = Pick<BrowseData, "generatedAt" | "stats"> & {
  books: HomeBookRow[];
  home: Record<string, { subjects: BrowseLinkRow[]; awards: BrowseLinkRow[]; recentWinners: RecentWinner[] }>;
};

const rankedSubjectFilters: Array<{ key: RankedSubjectFilter; label: string; subjects: string[] }> = [
  { key: "all", label: "All", subjects: [] },
  {
    key: "fiction",
    label: "Fiction",
    subjects: [
      "General Fiction",
      "Literary Fiction",
      "Contemporary Fiction",
      "Historical Fiction",
      "Speculative Fiction",
      "Mystery, Crime & Thriller",
      "Horror & Gothic",
      "Comic & Satirical Fiction",
      "War Fiction",
      "Family Saga",
      "Short Stories & Novellas",
    ],
  },
  { key: "biography", label: "Biography", subjects: ["Biography"] },
  { key: "history", label: "History", subjects: ["History", "American History", "World History"] },
  { key: "science", label: "Science", subjects: ["Science"] },
  { key: "politics", label: "Politics", subjects: ["Politics & Government"] },
];

export function ExplorerHome({ data, defaultRegion }: { data: HomeBrowseData; defaultRegion: AwardRegionFilter }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [region, setRegion] = useAwardRegion(defaultRegion);
  const [bookType, setBookType] = useBookTypeChoice();
  const [searchMode, setSearchMode] = useState<SearchMode>("semantic");
  const [queryExpansionModel, setQueryExpansionModel] = useState<SemanticQueryExpansionModel>(DEFAULT_REASONING_MODEL);
  const [tooltipMode, setTooltipMode] = useState<SearchMode | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("score");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [rankedSubject, setRankedSubject] = useState<RankedSubjectFilter>("all");

  const visibleSubjectFilters = useMemo(() => {
    if (bookType === "fiction") return [];
    if (bookType === "nonfiction") return rankedSubjectFilters.filter((filter) => filter.key !== "fiction");
    return rankedSubjectFilters;
  }, [bookType]);

  const rankedBooks = useMemo(() => {
    const q = query.trim().toLowerCase();
    const subjectFilter = visibleSubjectFilters.find((filter) => filter.key === rankedSubject);
    const subjectSet = new Set(subjectFilter?.subjects ?? []);
    const filtered = data.books.filter((book) => {
      if (bookRecognition(book, region).lists === 0) return false;
      if (!matchesBookTypeFilter(book, bookType)) return false;
      if (q && !book.searchText.includes(q)) return false;
      if (subjectSet.size && !book.subjects.some((subject) => subjectSet.has(subject))) return false;
      return true;
    });
    return [...filtered].sort((a, b) => {
      const primary = compareHomeBooks(a, b, sortKey, region);
      if (primary) return sortDirection === "asc" ? primary : -primary;
      return compareBrowseBookRecognition(a, b, region);
    });
  }, [bookType, data.books, query, rankedSubject, region, sortDirection, sortKey, visibleSubjectFilters]);

  const topBooks = rankedBooks.slice(0, 12);
  const browseData = useMemo(() => getBrowseData(data, region, bookType), [bookType, data, region]);
  const showingLabel = bookType === "all"
    ? `${regionLabel(region)} awards`
    : region === "all"
      ? `${bookTypeLabel(bookType)} awards`
      : `${regionLabel(region)} · ${bookTypeLabel(bookType)} awards`;

  function selectBookType(nextBookType: HomeBookTypeFilter) {
    setBookType(nextBookType);
    setRankedSubject("all");
  }

  function submitSearch(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = query.trim();
    if (!q) return;
    const mode = searchMode === "semantic"
      ? `&queryModel=${encodeURIComponent(queryExpansionModel)}`
      : "&mode=keyword";
    const typeParam = bookType !== "all" ? `&type=${encodeURIComponent(bookType)}` : "";
    router.push(`/books?q=${encodeURIComponent(q)}${mode}${typeParam}`);
  }

  function selectSemanticMode() {
    if (searchMode === "semantic") {
      // Clicking Semantic while already in it cycles the query expander. Kept as a
      // quiet discoverable rather than a visible control; the tooltip names the
      // current one.
      setQueryExpansionModel((model) => {
        const index = QUERY_EXPANSION_CYCLE.indexOf(model);
        return QUERY_EXPANSION_CYCLE[(index + 1) % QUERY_EXPANSION_CYCLE.length];
      });
      return;
    }
    setSearchMode("semantic");
  }

  function sortByColumn(nextSortKey: SortKey) {
    if (sortKey === nextSortKey) {
      setSortDirection((direction) => (direction === "asc" ? "desc" : "asc"));
      return;
    }
    setSortKey(nextSortKey);
    setSortDirection(defaultSortDirection(nextSortKey));
  }

  return (
    <>
    <BrowseTrailWriter label="the top books" slugs={topBooks.map((book) => book.slug)} />
    <main>
      <section className="home-hero-section bg-[var(--paper)]">
        <div className="home-hero-inner home-hero-grid mx-auto max-w-7xl px-4 pb-10 pt-14 sm:px-6 lg:px-8 lg:pb-12 lg:pt-20">
          <div className="home-hero-copy">
            <h1 className="home-hero-title max-w-2xl font-[var(--font-serif)] text-4xl font-light leading-[1.02] sm:text-5xl lg:text-5xl">
              A searchable index of major book prizes.
            </h1>
            <p className="home-hero-lede mt-6 max-w-2xl font-[var(--font-serif)] text-xl font-light leading-8 muted">
              The Book Prize Index is a free resource for browsing major{" "}
              <Link className="home-hero-link focus-ring" href="/awards?type=fiction">
                fiction
              </Link>{" "}
              and{" "}
              <Link className="home-hero-link focus-ring" href="/awards?type=nonfiction">
                nonfiction
              </Link>{" "}
              prizes and the books they recognize. There are currently{" "}
              <Link className="home-hero-link focus-ring whitespace-nowrap" href="/books">
                {data.stats.books.toLocaleString("en-US")} books
              </Link>{" "}
              listed.{" "}
              <span className="home-hero-byline home-hero-byline-inline">
                Edited by{" "}
                <Link className="home-hero-link focus-ring" href="/about">
                  Benjamin Breen
                </Link>
              </span>
            </p>
            {/* On phones the byline gets its own row, shared with Surprise me. */}
            <span className="home-hero-byline home-hero-byline-row">
              Edited by{" "}
              <Link className="home-hero-link focus-ring" href="/about">
                Benjamin Breen
              </Link>
            </span>
          </div>

          <div className="home-hero-side">
            <SurpriseMeButton className="home-hero-surprise" />

            <div className="home-search-panel home-hero-search">
              <form
                className="subjects-search home-search-capsule"
                onSubmit={submitSearch}
              >
                <div className="home-search-query-row">
                  <Search size={20} className="shrink-0 muted transition group-focus-within:text-[var(--ink)]" />
                  <input
                    aria-label="Search the book catalog"
                    className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-[color-mix(in_srgb,var(--muted)_78%,transparent)] sm:text-lg"
                    maxLength={600}
                    placeholder={searchMode === "semantic" ? "Describe a topic, era, or idea…" : "Search books or authors…"}
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                  {query.trim() ? (
                    <button
                      aria-label="Submit search"
                      className="semantic-submit semantic-submit-ready focus-ring inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-3 text-xs"
                      type="submit"
                    >
                      <span className="hidden sm:inline">Enter</span>
                      <CornerDownLeft size={13} />
                    </button>
                  ) : null}
                </div>
                <div className="home-search-mode-toggle" aria-label="Search mode" onMouseLeave={() => setTooltipMode(null)}>
                  <button
                    aria-describedby="home-search-mode-help"
                    aria-label="Keyword search"
                    className={`home-search-mode-button focus-ring ${searchMode === "keyword" ? "home-search-mode-button-active" : ""}`}
                    onBlur={() => setTooltipMode(null)}
                    onClick={() => setSearchMode("keyword")}
                    onFocus={() => setTooltipMode("keyword")}
                    onMouseEnter={() => setTooltipMode("keyword")}
                    type="button"
                  >
                    Keyword
                  </button>
                  <button
                    aria-describedby="home-search-mode-help"
                    aria-label="Meaning search"
                    className={`home-search-mode-button focus-ring ${searchMode === "semantic" ? "home-search-mode-button-active" : ""}`}
                    onBlur={() => setTooltipMode(null)}
                    onClick={selectSemanticMode}
                    onFocus={() => setTooltipMode("semantic")}
                    onMouseEnter={() => setTooltipMode("semantic")}
                    type="button"
                  >
                    Meaning
                  </button>
                  <span
                    className={`home-mode-tooltip home-mode-tooltip-${tooltipMode ?? searchMode} ${tooltipMode ? "home-mode-tooltip-visible" : ""}`}
                    id="home-search-mode-help"
                    role="tooltip"
                  >
                    {tooltipMode === "semantic" ? (
                      <>
                        <span className="home-mode-tooltip-label">Meaning (Semantic)</span>
                        <span>Uses machine learning to find books, awards, and subjects related to what you describe, even when the exact words do not appear.</span>
                        <span className="home-mode-tooltip-note">{`Query expander: ${queryExpansionModelLabel(queryExpansionModel)}. Click Meaning again to switch.`}</span>
                      </>
                    ) : (
                      <>
                        <span className="home-mode-tooltip-label">Keyword</span>
                        <span>Looks for the exact words you type in titles, authors, awards, subjects, publishers, and catalog text.</span>
                      </>
                    )}
                  </span>
                </div>
              </form>
              <div className="home-search-controls">
                <div className="flex flex-wrap items-end gap-4">
                  <FilterGroup label="Region">
                    {(["all", "us", "international"] as const).map((item) => (
                      <FilterButton key={item} active={region === item} onClick={() => setRegion(item)}>
                        {regionLabel(item)}
                      </FilterButton>
                    ))}
                  </FilterGroup>
                  <FilterGroup label="Book type">
                    {(["all", "fiction", "nonfiction"] as const).map((item) => (
                      <FilterButton key={item} active={bookType === item} onClick={() => selectBookType(item)}>
                        {bookTypeLabel(item)}
                      </FilterButton>
                    ))}
                  </FilterGroup>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <RecentWinnersShelf winners={browseData.recentWinners ?? []} />

      <section className="home-browse-section border-y hairline" id="subjects">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="home-browse-status flex items-center gap-3 border-b hairline py-4 text-sm muted">
            <Filter size={16} />
            <span>
              Showing: <strong className="font-medium text-[var(--ink)]">{showingLabel}</strong>
            </span>
            {region !== "all" || bookType !== "all" ? (
              <button
                className="home-browse-clear focus-ring touch-target ml-auto inline-flex items-center gap-1.5"
                onClick={() => {
                  setRegion("all");
                  selectBookType("all");
                }}
                type="button"
              >
                <X aria-hidden="true" size={13} />
                Show all
              </button>
            ) : null}
          </div>
        </div>
        <div className="home-browse-grid mx-auto grid max-w-7xl gap-0 px-4 sm:px-6 md:grid-cols-2 lg:px-8">
          <BrowseList
            title="Browse by subject"
            seeAllHref="/subjects"
            items={browseData.subjects.slice(0, 8).map((subject) => ({
              id: subject.id,
              label: subject.name,
              count: subject.count,
              href: `/subjects/${subject.slug}`,
            }))}
          />
          <BrowseList
            title="Browse by prize"
            id="awards"
            seeAllHref="/awards"
            items={browseData.awards.slice(0, 8).map((award) => ({
              id: award.id,
              label: award.name,
              count: award.count,
              href: `/awards/${award.slug}`,
            }))}
          />
        </div>
      </section>

      <section className="home-ranked-section mx-auto max-w-7xl px-4 py-7 sm:px-6 sm:py-9 lg:px-8 lg:py-10" id="books">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="font-[var(--font-mono)] text-xs uppercase tracking-[0.18em] muted">Ranked catalog</p>
            <h2 className="mt-2 font-[var(--font-serif)] text-2xl font-light sm:text-3xl">Highest recognition scores</h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 muted">
              Weighted by wins and list placements, with established major prizes carrying more weight. Read the{" "}
              <Link className="underline decoration-[var(--line)] underline-offset-4 hover:text-[var(--ink)]" href="/methodology#ranking">
                scoring methodology
              </Link>.
            </p>
          </div>
          {visibleSubjectFilters.length ? (
            <div className="grid justify-items-start gap-2 font-[var(--font-mono)] text-xs sm:justify-items-end">
              <div className="home-ranked-subjects flex max-w-full gap-2">
                {visibleSubjectFilters.map((filter) => (
                  <button
                    key={filter.key}
                    className={`home-subject-pill home-subject-pill-${filter.key} focus-ring ${rankedSubject === filter.key ? "home-subject-pill-active" : ""}`}
                    onClick={() => setRankedSubject(filter.key)}
                    type="button"
                  >
                    {filter.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <label className="home-ranked-mobile-sort mb-3 flex items-center justify-between gap-3 border-y hairline py-2.5 text-sm lg:hidden">
          <span className="filter-label">Sort books</span>
          <select
            aria-label="Sort ranked books"
            className="filter-select"
            onChange={(event) => {
              const nextSortKey = event.target.value as SortKey;
              setSortKey(nextSortKey);
              setSortDirection(defaultSortDirection(nextSortKey));
            }}
            value={sortKey}
          >
            <option value="score">Recognition score</option>
            <option value="year">First listed</option>
            <option value="title">Title A–Z</option>
            <option value="author">Author A–Z</option>
            <option value="wins">Most wins</option>
            <option value="lists">Most lists</option>
          </select>
        </label>

        <div className="grid gap-px overflow-hidden border hairline bg-[var(--line)] sm:grid-cols-2 lg:hidden">
          {topBooks.map((book, index) => (
            <HomeRankedCard book={book} index={index} key={book.id} region={region} />
          ))}
        </div>

        <div className="hidden overflow-x-auto border hairline panel lg:block">
          <table className="w-full min-w-[860px] border-collapse text-left">
            <thead className="font-[var(--font-mono)] text-xs uppercase tracking-[0.08em] muted">
              <tr className="border-b hairline">
                <HomeSortHeader active={sortKey === "score"} direction={sortDirection} label="Score" onClick={() => sortByColumn("score")} />
                <HomeSortHeader active={sortKey === "year"} direction={sortDirection} label="First listed" onClick={() => sortByColumn("year")} />
                <HomeSortHeader active={sortKey === "title"} direction={sortDirection} label="Title" onClick={() => sortByColumn("title")} />
                <HomeSortHeader active={sortKey === "author"} direction={sortDirection} label="Author" onClick={() => sortByColumn("author")} />
                <HomeSortHeader active={sortKey === "wins"} direction={sortDirection} label="Wins" onClick={() => sortByColumn("wins")} />
                <HomeSortHeader active={sortKey === "lists"} direction={sortDirection} label="Lists" onClick={() => sortByColumn("lists")} />
                <HomeSortHeader active={sortKey === "imprint"} direction={sortDirection} label="Imprint" onClick={() => sortByColumn("imprint")} />
                <HomeSortHeader active={sortKey === "publisher"} direction={sortDirection} label="Publisher" onClick={() => sortByColumn("publisher")} />
              </tr>
            </thead>
            <tbody>
              {topBooks.map((book, index) => {
                const stats = bookRecognition(book, region);
                return (
                  <tr
                    key={book.id}
                    className="book-table-row fade-up border-b hairline transition hover:bg-[var(--accent-soft)]"
                    style={{ animationDelay: `${Math.min(index * 18, 140)}ms` }}
                  >
                    <td className="plain-number px-4 py-4 text-sm font-medium">{stats.score}</td>
                    <td className="plain-number px-4 py-4 text-sm muted">{stats.firstRecognitionYear ?? "—"}</td>
                    <td className="px-4 py-4">
                      <Link
                        className="focus-ring grid w-full grid-cols-[2.15rem_minmax(0,1fr)] items-center gap-3 text-left font-[var(--font-serif)] text-xl font-light transition hover:text-[var(--accent)]"
                        href={`/books/${book.slug}`}
                        title={book.title}
                      >
                        <HomeBookCover book={book} />
                        <span className="line-clamp-2">{book.title}</span>
                      </Link>
                    </td>
                    <td className="px-4 py-4 text-sm"><AuthorLinks authors={book.authors} /></td>
                    <td className="plain-number px-4 py-4 text-sm">{stats.wins}</td>
                    <td className="plain-number px-4 py-4 text-sm">{stats.lists}</td>
                    <td className={`px-4 py-4 text-sm ${book.imprint ? "" : "book-missing-value"}`}>{book.imprint || "Unknown"}</td>
                    <td className={`px-4 py-4 text-sm ${book.publisher ? "muted" : "book-missing-value"}`}>{book.publisher || "Not yet sourced"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="home-stats-section mx-auto max-w-7xl px-4 pb-14 sm:px-6 lg:px-8" id="publishers">
        <div className="grid gap-4 border-t hairline pt-8 font-[var(--font-mono)] text-xs muted sm:grid-cols-5">
          <Stat label="Books" value={data.stats.books} />
          <Stat label="Award appearances" value={data.stats.appearances} />
          <Stat label="Award programs" value={data.stats.programs} />
          <Stat label="Prize categories" value={data.stats.prizes} />
          <Stat label="Imprints" value={data.stats.imprints} />
        </div>
      </section>
    </main>
    </>
  );
}

function BrowseList({
  title,
  items,
  id,
  seeAllHref,
}: {
  title: string;
  id?: string;
  items: { id: string; label: string; count: number; href: string }[];
  seeAllHref: string;
}) {
  const maxCount = Math.max(1, ...items.map((item) => item.count));
  return (
    <div className="home-browse-list min-w-0 py-8 md:px-6 md:[&:first-child]:border-r md:[&:first-child]:pl-0 md:[&:last-child]:pr-0 lg:px-8 hairline" id={id}>
      <h2 className="mb-5 font-[var(--font-mono)] text-xs uppercase tracking-[0.22em] muted">{title}</h2>
      <div className="border-t hairline">
        {items.map((item) => (
          <Link
            href={item.href}
            key={item.id}
            className="group relative flex min-h-10 items-center justify-between gap-4 border-b hairline py-2.5 transition hover:bg-[color-mix(in_srgb,var(--panel)_74%,transparent)]"
          >
            <span aria-hidden="true" className="browse-count-bar" style={{ width: `${(item.count / maxCount) * 100}%` }} />
            <span className="text-base font-medium leading-snug">{item.label}</span>
            <span className="flex shrink-0 items-center gap-3 text-sm muted">
              <span>
                <span className="plain-number">{item.count.toLocaleString("en-US")}</span> {item.count === 1 ? "book" : "books"}
              </span>
              <ArrowRight size={15} className="transition group-hover:translate-x-1" />
            </span>
          </Link>
        ))}
      </div>
      <Link
        className="focus-ring group mx-auto mt-5 flex min-w-40 items-center justify-center gap-2 rounded-md border hairline px-5 py-3 text-sm transition hover:border-[color-mix(in_srgb,var(--ink)_36%,var(--line))] hover:bg-[var(--panel)] hover:text-[var(--ink)] hover:shadow-[0_10px_24px_color-mix(in_srgb,var(--ink)_5%,transparent)]"
        href={seeAllHref}
      >
        See all
        <ArrowRight size={14} className="transition group-hover:translate-x-1" />
      </Link>
    </div>
  );
}

function HomeSortHeader({
  active,
  direction,
  label,
  onClick,
}: {
  active: boolean;
  direction: SortDirection;
  label: string;
  onClick: () => void;
}) {
  return (
    <th className="px-4 py-3 font-normal">
      <button
        aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : undefined}
        className={`home-sort-header focus-ring inline-flex items-center gap-1.5 ${active ? "home-sort-header-active" : ""}`}
        onClick={onClick}
        type="button"
      >
        {label}
        {active ? (direction === "asc" ? <ChevronUp size={12} /> : <ChevronDown size={12} />) : <ChevronsUpDown size={12} />}
      </button>
    </th>
  );
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="home-filter-group">
      <p className="filter-label mb-2">{label}</p>
      <div className="segmented-control">
        {children}
      </div>
    </div>
  );
}

function FilterButton({
  active,
  children,
  onClick,
}: {
  active: boolean;
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      className={`segment-button focus-ring min-w-20 ${active ? "segment-button-active" : ""}`}
      onClick={onClick}
      type="button"
    >
      {children}
    </button>
  );
}

function HomeBookCover({ book }: { book: HomeBookRow }) {
  const [imageFailed, setImageFailed] = useState(false);
  if (book.thumbnailUrl && !imageFailed) {
    return (
      <span className="home-book-cover" aria-hidden="true">
        <CoverImg loading="lazy" decoding="async" src={book.thumbnailUrl} onError={() => setImageFailed(true)} />
      </span>
    );
  }
  return (
    <span className="home-book-cover home-book-cover-placeholder" aria-hidden="true">
      {book.title.charAt(0)}
    </span>
  );
}

function HomeRankedCard({
  book,
  index,
  region,
}: {
  book: HomeBookRow;
  index: number;
  region: AwardRegionFilter;
}) {
  const stats = bookRecognition(book, region);
  return (
    <Link
      className="home-ranked-card focus-ring fade-up bg-[var(--paper)]"
      href={`/books/${book.slug}`}
      style={{ animationDelay: `${Math.min(index * 18, 140)}ms` }}
    >
      <span className="grid min-w-0 grid-cols-[2.8rem_minmax(0,1fr)_auto] items-start gap-3">
        <HomeBookCover book={book} />
        <span className="min-w-0">
          <span className="line-clamp-2 font-[var(--font-serif)] text-lg font-light leading-6">{book.title}</span>
          <span className="mt-1 block truncate text-sm muted">{book.author}</span>
        </span>
        <ArrowRight className="home-ranked-card-arrow muted" size={15} />
      </span>
      <span className="mt-3 grid grid-cols-4 gap-2 border-t hairline pt-2.5">
        <HomeRankedMetric label="Score" value={stats.score} />
        <HomeRankedMetric label="First" value={stats.firstRecognitionYear ?? "—"} />
        <HomeRankedMetric label="Wins" value={stats.wins} />
        <HomeRankedMetric label="Lists" value={stats.lists} />
      </span>
    </Link>
  );
}

function HomeRankedMetric({ label, value }: { label: string; value: number | string }) {
  return (
    <span className="min-w-0">
      <span className="block font-[var(--font-mono)] text-[0.58rem] uppercase tracking-[0.1em] muted">{label}</span>
      <span className="plain-number mt-0.5 block text-sm">{value}</span>
    </span>
  );
}

function compareHomeBooks(a: HomeBookRow, b: HomeBookRow, sortKey: SortKey, region: AwardRegionFilter) {
  const aStats = bookRecognition(a, region);
  const bStats = bookRecognition(b, region);
  if (sortKey === "score") return aStats.score - bStats.score;
  if (sortKey === "wins") return aStats.wins - bStats.wins;
  if (sortKey === "lists") return aStats.lists - bStats.lists;
  if (sortKey === "year") return (aStats.firstRecognitionYear ?? 0) - (bStats.firstRecognitionYear ?? 0);
  if (sortKey === "author") return a.author.localeCompare(b.author);
  if (sortKey === "imprint") return (a.imprint ?? "").localeCompare(b.imprint ?? "");
  if (sortKey === "publisher") return (a.publisher ?? "").localeCompare(b.publisher ?? "");
  return a.title.localeCompare(b.title);
}

function defaultSortDirection(sortKey: SortKey): SortDirection {
  return sortKey === "year" || sortKey === "wins" || sortKey === "lists" || sortKey === "score" ? "desc" : "asc";
}

function getBrowseData(data: HomeBrowseData, region: AwardRegionFilter, bookType: HomeBookTypeFilter) {
  return data.home[`${region}:${bookType}`] ?? data.home[`${region}:all`];
}

const QUERY_EXPANSION_CYCLE: readonly SemanticQueryExpansionModel[] = [
  DEFAULT_REASONING_MODEL,
  ALTERNATE_REASONING_MODEL,
  "gemini-3.5-flash",
];

function queryExpansionModelLabel(model: SemanticQueryExpansionModel) {
  return llmDisplayName(model);
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <p>{label}</p>
      <p className="plain-number mt-1 text-2xl text-[var(--ink)]">{value.toLocaleString("en-US")}</p>
    </div>
  );
}
