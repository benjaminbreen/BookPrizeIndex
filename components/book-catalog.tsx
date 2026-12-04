"use client";

import { WinsCount, WinsSummary } from "@/components/wins-count";
import { subjectsMatchingQuery } from "@/lib/search-suggestions";
import { BookHeadline } from "@/components/book-headline";
import { CatalogLoadingState, SemanticLoadingState } from "@/components/semantic-loading-state";
import { CoverImg } from "@/components/cover-image";
import Link from "next/link";
import type React from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { BookOpen, CornerDownLeft, ChevronDown, ChevronLeft, ChevronRight, ChevronsUpDown, Info, Rows2, Rows3, Rows4, Search, SlidersHorizontal, X } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { AuthorLinks } from "@/components/author-links";
import { BookDrawer } from "@/components/book-drawer";
import { BrowseTrailWriter } from "@/components/browse-trail-writer";
import { SemanticListActions, ShareResultsButton } from "@/components/semantic-list-actions";
import { ShelfNeighborhood } from "@/components/shelf-neighborhood";
import { SearchModeSelect } from "@/components/ui/design-primitives";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useSemanticBookSearch, type SemanticSearchDiagnostics } from "@/components/use-semantic-book-search";
import { useAwardRegion } from "@/components/use-award-region";
import { languageFilterLabel, useLanguageFilter } from "@/components/use-language-filter";
import { bookDisplayTitle, bookOriginalTitleAside } from "@/lib/book-language";
import { bookTypeLabel, matchesBookTypeFilter, normalizeBookTypeFilter, type BookTypeFilter } from "@/lib/book-type";
import { DEFAULT_REASONING_MODEL, ALTERNATE_REASONING_MODEL } from "@/lib/llm-models";
import { type AwardRegionFilter, regionLabel } from "@/lib/award-region";
import { bookHeadline, bookRecognition, compareBrowseBookRecognition } from "@/lib/browse-ranking";
import type { BrowseBookRow } from "@/lib/browse-types";
import type { LibraryShelfNeighborhood } from "@/lib/library-shelf-types";
import type { SemanticListDraft } from "@/lib/semantic-list";
import {
  semanticAdventurousConcepts,
  semanticCoreConcepts,
  semanticRetrievalModeForQuery,
  type SemanticQueryExpansionModel,
  type SemanticQueryInterpretation,
  type SemanticRetrievalMode,
} from "@/lib/semantic-search";
import { bookDetailUrl } from "@/lib/book-detail-url";
import { rollupSubjectName, rollupSubjectSlug } from "@/lib/subject-rollup";

type BookSortKey = "score" | "year" | "title" | "author" | "wins" | "lists" | "imprint" | "publisher" | "subject";
type AwardOption = { id: string; awardIds: string[]; name: string; shortName?: string };
type CatalogOption = { value: string; label: string };
type RemoteBookCatalog = {
  initialTotal: number;
  publisherOptions: Array<{ id: string; name: string }>;
  subjectOptions: CatalogOption[];
};

type MetadataFilter = "all" | "complete" | "missing" | "has_cover" | "missing_cover" | "missing_publisher";

const metadataFilterLabels: Record<MetadataFilter, string> = {
  all: "All metadata",
  complete: "Complete basics",
  missing: "Missing basics",
  has_cover: "Has cover",
  missing_cover: "Missing cover",
  missing_publisher: "Missing publisher",
};

const bookSortLabels: Record<BookSortKey, string> = {
  score: "Score",
  wins: "Most wins",
  lists: "Most lists",
  year: "Newest year",
  title: "Title A-Z",
  author: "Author A-Z",
  publisher: "Publisher A-Z",
  imprint: "Imprint A-Z",
  subject: "Subject A-Z",
};

export function BookCatalog({
  awardOptions,
  books,
  title = "Books",
  deck,
  secondaryDeck,
  limit,
  compactHeader = false,
  wideLayout = false,
  defaultRegion = "all",
  remote,
}: {
  awardOptions: AwardOption[];
  books: BrowseBookRow[];
  title?: string | null;
  deck?: React.ReactNode;
  secondaryDeck?: React.ReactNode;
  limit?: number;
  compactHeader?: boolean;
  wideLayout?: boolean;
  defaultRegion?: AwardRegionFilter;
  remote?: RemoteBookCatalog;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeMode = searchParamsMode(searchParams.get("mode"));
  const routeQueryExpansionModel = searchParamsQueryExpansionModel(searchParams.get("queryModel"));
  const routeRetrievalOverride = searchParamsRetrievalMode(searchParams.get("semanticMode"));
  const [sortKey, setSortKey] = useState<BookSortKey>("score");
  const [region, setStoredRegion] = useAwardRegion(defaultRegion);
  const [language, setLanguage] = useLanguageFilter();
  const [mode, setModeState] = useState<"keyword" | "semantic">(() => routeMode);
  const [queryExpansionModel, setQueryExpansionModel] = useState<SemanticQueryExpansionModel>(() => routeQueryExpansionModel);
  const [retrievalOverride, setRetrievalOverride] = useState<SemanticRetrievalMode | null>(() => routeRetrievalOverride);
  const [subjectFilter, setSubjectFilter] = useState("");
  const [bookTypeFilter, setBookTypeFilter] = useState<BookTypeFilter>(() => normalizeBookTypeFilter(searchParams.get("type")));
  const [awardFilter, setAwardFilter] = useState("");
  const [publisherFilter, setPublisherFilter] = useState("");
  const [metadataFilter, setMetadataFilter] = useState<MetadataFilter>("all");
  const [showOptions, setShowOptions] = useState(false);
  const [showStickyCatalogSummary, setShowStickyCatalogSummary] = useState(false);
  const [page, setPage] = useState(1);
  const [activeBookId, setActiveBookId] = useState<string | null>(null);
  const [expandedShelfBookId, setExpandedShelfBookId] = useState<string | null>(null);
  const [shelfLoadingBookId, setShelfLoadingBookId] = useState<string | null>(null);
  const [shelfNeighborhoods, setShelfNeighborhoods] = useState<Record<string, LibraryShelfNeighborhood | null>>({});
  const [density, setDensity] = useState<"compact" | "normal" | "roomy">("normal");
  const [showSemanticDetails, setShowSemanticDetails] = useState(false);
  const [remoteRows, setRemoteRows] = useState(books);
  const [remoteTotal, setRemoteTotal] = useState(remote?.initialTotal ?? books.length);
  const [remoteLoading, setRemoteLoading] = useState(false);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const catalogPanelRef = useRef<HTMLDivElement>(null);
  const topicFilter = searchParams.get("topic");
  const urlQuery = searchParams.get("q") ?? "";
  const [query, setQuery] = useState(urlQuery);
  const [semanticQuery, setSemanticQuery] = useState(urlQuery);
  const retrievalMode = retrievalOverride ?? semanticRetrievalModeForQuery(semanticQuery);
  const activeQuery = mode === "semantic" ? semanticQuery : query;
  const pageSize = 100;
  const selectedAwardIds = useMemo(
    () => awardOptions.find((award) => award.id === awardFilter)?.awardIds ?? [],
    [awardFilter, awardOptions],
  );
  const awardBookIds = useMemo(() => {
    if (!selectedAwardIds.length) return null;
    return new Set(
      books
        .filter((book) => {
          const recognition = bookRecognition(book, region);
          return selectedAwardIds.some((awardId) => recognition.awardIds.includes(awardId));
        })
        .map((book) => book.id),
    );
  }, [books, region, selectedAwardIds]);
  const publisherOptions = useMemo(() => remote?.publisherOptions ??
    [...new Map(books.filter((book) => book.publisherId && book.publisher).map((book) => [book.publisherId!, { id: book.publisherId!, name: book.publisher! }])).values()]
      .sort((a, b) => a.name.localeCompare(b.name)), [books, remote?.publisherOptions]);
  const catalogSubjectOptions = useMemo(() => remote?.subjectOptions ?? subjectOptions(books), [books, remote?.subjectOptions]);
  const hasActiveFilters = Boolean(query || topicFilter || subjectFilter || awardFilter || publisherFilter || bookTypeFilter !== "all" || metadataFilter !== "all");
  const structuredRows = useMemo(() => {
    return books.filter((book) => {
      if (bookRecognition(book, region).lists === 0) return false;
      if (!matchesBookTypeFilter(book, bookTypeFilter)) return false;
      // Untranslated books stay in the catalog and on award pages; this only
      // withholds them from browse and retrieval until the reader opts in.
      if (language === "english" && !book.readableInEnglish) return false;
      if (topicFilter && !book.topics.includes(topicFilter)) return false;
      if (subjectFilter && !book.subjects.some((subject) => rollupSubjectName(subject) === subjectFilter)) return false;
      if (awardBookIds && !awardBookIds.has(book.id)) return false;
      if (publisherFilter && book.publisherId !== publisherFilter) return false;
      if (!matchesMetadataFilter(book, metadataFilter)) return false;
      return true;
    });
  }, [awardBookIds, bookTypeFilter, books, language, metadataFilter, publisherFilter, region, subjectFilter, topicFilter]);
  const semanticCandidateBookIds = useMemo(() => remote ? [] : structuredRows.map((book) => book.id), [remote, structuredRows]);
  const semanticCandidateFilters = useMemo(() => remote ? ({
    awardIds: selectedAwardIds.length ? selectedAwardIds : undefined,
    bookType: bookTypeFilter,
    metadata: metadataFilter,
    publisherId: publisherFilter || undefined,
    region,
    subject: subjectFilter || undefined,
    topic: topicFilter || undefined,
    language: language === "all" ? ("all" as const) : ("english" as const),
  }) : undefined, [bookTypeFilter, language, metadataFilter, publisherFilter, region, remote, selectedAwardIds, subjectFilter, topicFilter]);
  const semanticSearch = useSemanticBookSearch({
    candidateBookIds: semanticCandidateBookIds,
    enabled: mode === "semantic",
    filters: semanticCandidateFilters,
    limit: 500,
    query: semanticQuery,
    queryExpansionModel,
    retrievalMode,
  });
  const semanticResultByBookId = useMemo(() => new Map(semanticSearch.results.map((result, index) => [result.bookId, { ...result, index }])), [semanticSearch.results]);
  const remoteSemanticReady = mode === "semantic"
    && semanticQuery.trim().length >= 3
    && semanticSearch.query === semanticQuery.trim()
    && !semanticSearch.loading
    && semanticSearch.diagnostics?.retrievalMode === retrievalMode;
  const remoteSemanticBookIds = useMemo(
    () => remoteSemanticReady ? semanticSearch.results.map((result) => result.bookId) : [],
    [remoteSemanticReady, semanticSearch.results],
  );
  const remoteSemanticKey = remoteSemanticBookIds.join("|");
  const filteredRows = useMemo(() => {
    const trimmedQuery = activeQuery.trim();
    const hasCurrentSemanticResponse = mode === "semantic"
      && trimmedQuery.length >= 3
      && semanticSearch.query === trimmedQuery
      && !semanticSearch.loading
      && semanticSearch.diagnostics?.retrievalMode === retrievalMode;
    if (hasCurrentSemanticResponse && semanticSearch.results.length) {
      return structuredRows
        .filter((book) => semanticResultByBookId.has(book.id))
        .sort((a, b) => (semanticResultByBookId.get(a.id)?.index ?? 0) - (semanticResultByBookId.get(b.id)?.index ?? 0));
    }
    if (hasCurrentSemanticResponse && !semanticSearch.error) {
      return [];
    }
    const filtered = filterBookRowsByQuery(structuredRows, activeQuery);
    return sortBookRows(filtered, sortKey, region);
  }, [activeQuery, mode, region, retrievalMode, semanticResultByBookId, semanticSearch.diagnostics, semanticSearch.error, semanticSearch.loading, semanticSearch.query, semanticSearch.results.length, sortKey, structuredRows]);

  const totalRows = remote ? remoteTotal : limit ? Math.min(filteredRows.length, limit) : filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const safePage = Math.min(page, totalPages);
  const rows = remote ? remoteRows : filteredRows.slice((safePage - 1) * pageSize, safePage * pageSize);
  const pageNumbers = paginationRange(safePage, totalPages);
  // Arrow-key navigation on book pages walks the whole filtered list, not just
  // the visible page, so it keeps going past a pagination boundary.
  const trailSlugs = (remote ? rows : limit ? filteredRows.slice(0, limit) : filteredRows).map((book) => book.slug);
  const rowPadding = density === "compact" ? "py-1.5" : density === "roomy" ? "py-4" : "py-2.5";
  const coverSize = density === "roomy" ? "large" : "standard";
  const showRowCovers = density !== "compact";
  // At tablet widths, prioritize the columns needed to identify and compare a book.
  // The secondary bibliographic columns return on larger screens, where they no
  // longer take space from titles.
  const tableMinWidth = wideLayout ? "min-w-[760px] 2xl:min-w-[1320px]" : "min-w-[760px] 2xl:min-w-[1180px]";
  const showDenseCatalogControls = wideLayout && !compactHeader;
  const activeBookIndex = activeBookId ? rows.findIndex((book) => book.id === activeBookId) : -1;
  useEffect(() => {
    setQuery(urlQuery);
    setSemanticQuery(routeMode === "semantic" ? urlQuery : "");
    setPage(1);
  }, [routeMode, urlQuery]);

  useEffect(() => {
    setModeState(routeMode);
  }, [routeMode]);

  useEffect(() => {
    setQueryExpansionModel(routeQueryExpansionModel);
  }, [routeQueryExpansionModel]);

  useEffect(() => {
    if (routeMode === "semantic") setRetrievalOverride(routeRetrievalOverride);
  }, [routeMode, routeRetrievalOverride]);

  useEffect(() => {
    setActiveBookId(null);
    setExpandedShelfBookId(null);
  }, [searchParams]);

  useEffect(() => {
    const updateStickySummary = () => {
      const panel = catalogPanelRef.current;
      if (!panel) return;
      setShowStickyCatalogSummary(panel.getBoundingClientRect().top < 76);
    };
    updateStickySummary();
    window.addEventListener("scroll", updateStickySummary, { passive: true });
    window.addEventListener("resize", updateStickySummary);
    return () => {
      window.removeEventListener("scroll", updateStickySummary);
      window.removeEventListener("resize", updateStickySummary);
    };
  }, []);

  useEffect(() => {
    if (!remote) return;
    const semanticRequested = mode === "semantic" && semanticQuery.trim().length >= 3;
    if (semanticRequested && !remoteSemanticReady && !semanticSearch.error) return;

    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      setRemoteLoading(true);
      setRemoteError(null);
      try {
        const response = await fetch("/api/books/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            awardIds: selectedAwardIds.length ? selectedAwardIds : undefined,
            bookType: bookTypeFilter,
            language: language === "all" ? "all" : "english",
            metadata: metadataFilter,
            page,
            pageSize,
            publisherId: publisherFilter || undefined,
            query: semanticRequested && remoteSemanticReady ? undefined : activeQuery,
            region,
            semanticBookIds: semanticRequested && remoteSemanticReady ? remoteSemanticBookIds : undefined,
            sort: sortKey,
            subject: subjectFilter || undefined,
            topic: topicFilter || undefined,
          }),
          signal: controller.signal,
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !Array.isArray(result.rows)) throw new Error(result.error ?? `Catalog request failed (${response.status}).`);
        setRemoteRows(result.rows);
        setRemoteTotal(Number(result.total) || 0);
        if (Number(result.page) && Number(result.page) !== page) setPage(Number(result.page));
      } catch (error) {
        if (controller.signal.aborted) return;
        setRemoteError(error instanceof Error ? error.message : "Could not update the catalog.");
      } finally {
        if (!controller.signal.aborted) setRemoteLoading(false);
      }
    }, mode === "keyword" && activeQuery.trim() ? 220 : 0);

    return () => {
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [activeQuery, bookTypeFilter, language, metadataFilter, mode, page, publisherFilter, region, remote, remoteSemanticBookIds, remoteSemanticKey, remoteSemanticReady, selectedAwardIds, semanticQuery, semanticSearch.error, sortKey, subjectFilter, topicFilter]);

  function openBook(book: BrowseBookRow) {
    setActiveBookId(book.id);
  }

  function openBookFromLink(event: React.MouseEvent<HTMLAnchorElement>, book: BrowseBookRow) {
    event.stopPropagation();
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    openBook(book);
  }

  async function toggleShelf(event: React.MouseEvent, book: BrowseBookRow) {
    event.preventDefault();
    event.stopPropagation();
    if (expandedShelfBookId === book.id) {
      setExpandedShelfBookId(null);
      return;
    }
    setExpandedShelfBookId(book.id);
    if (shelfNeighborhoods[book.id] !== undefined) return;
    setShelfLoadingBookId(book.id);
    try {
      const response = await fetch(bookDetailUrl(book.id));
      const payload = await response.json() as { shelfNeighborhood?: LibraryShelfNeighborhood };
      setShelfNeighborhoods((current) => ({ ...current, [book.id]: payload.shelfNeighborhood ?? null }));
    } catch {
      setShelfNeighborhoods((current) => ({ ...current, [book.id]: null }));
    } finally {
      setShelfLoadingBookId((current) => current === book.id ? null : current);
    }
  }

  function resetFilters() {
    setQuery("");
    setSemanticQuery("");
    setBookTypeFilter("all");
    setSubjectFilter("");
    setAwardFilter("");
    setPublisherFilter("");
    setMetadataFilter("all");
    setPage(1);
    if (topicFilter || urlQuery || searchParams.get("type")) router.replace(pathname, { scroll: false });
  }

  function setMode(nextMode: "keyword" | "semantic") {
    setModeState(nextMode);
    if (nextMode === "semantic") setSemanticQuery("");
    setPage(1);
    const nextParams = new URLSearchParams(searchParams.toString());
    if (nextMode === "semantic") {
      setRetrievalOverride(null);
      nextParams.delete("mode");
      nextParams.set("queryModel", queryExpansionModel);
      nextParams.delete("semanticMode");
    } else {
      nextParams.set("mode", "keyword");
      nextParams.delete("queryModel");
      nextParams.delete("semanticMode");
    }
    const queryString = nextParams.toString();
    router.replace(queryString ? `${pathname}?${queryString}` : pathname, { scroll: false });
  }

  /** Reruns the current query in the other search mode, from the empty-results suggestions. */
  function retryInMode(nextMode: "keyword" | "semantic") {
    const nextQuery = query.trim();
    setModeState(nextMode);
    setRetrievalOverride(null);
    setSemanticQuery(nextMode === "semantic" ? nextQuery : "");
    setPage(1);
    const nextParams = new URLSearchParams(searchParams.toString());
    if (nextMode === "semantic") {
      nextParams.delete("mode");
      nextParams.set("queryModel", queryExpansionModel);
    } else {
      nextParams.set("mode", "keyword");
      nextParams.delete("queryModel");
    }
    nextParams.delete("semanticMode");
    if (nextQuery) nextParams.set("q", nextQuery);
    router.replace(`${pathname}?${nextParams.toString()}`, { scroll: false });
  }

  function browseSubjectInstead(subject: string) {
    clearQuery();
    setSubjectFilter(subject);
  }

  function setSemanticRetrievalMode(nextMode: SemanticRetrievalMode | null) {
    setRetrievalOverride(nextMode);
    setPage(1);
    const nextParams = new URLSearchParams(searchParams.toString());
    if (nextMode) nextParams.set("semanticMode", nextMode);
    else nextParams.delete("semanticMode");
    const queryString = nextParams.toString();
    router.replace(queryString ? `${pathname}?${queryString}` : pathname, { scroll: false });
  }

  function setRegion(nextRegion: AwardRegionFilter) {
    setStoredRegion(nextRegion);
    setPage(1);
  }

  function clearQuery() {
    setQuery("");
    setSemanticQuery("");
    setPage(1);
    if (!urlQuery) return;
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete("q");
    nextParams.delete("book");
    const queryString = nextParams.toString();
    router.replace(queryString ? `${pathname}?${queryString}` : pathname, { scroll: false });
  }

  function submitSemanticQuery() {
    if (mode !== "semantic") return;
    const nextQuery = query.trim();
    setRetrievalOverride(null);
    setSemanticQuery(nextQuery);
    setPage(1);
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set("q", nextQuery);
    nextParams.delete("semanticMode");
    nextParams.delete("book");
    const queryString = nextParams.toString();
    router.replace(queryString ? `${pathname}?${queryString}` : pathname, { scroll: false });
  }

  function clearTopicFilter() {
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.delete("topic");
    nextParams.delete("book");
    setPage(1);
    const queryString = nextParams.toString();
    router.replace(queryString ? `${pathname}?${queryString}` : pathname, { scroll: false });
  }

  const activeFilterChips = [
    activeQuery.trim()
      ? {
          id: "query",
          label: `Search: ${activeQuery.trim()}`,
          onRemove: clearQuery,
        }
      : null,
    topicFilter
      ? {
          id: "topic",
          label: `Topic: ${titleCaseLabel(topicFilter)}`,
          onRemove: clearTopicFilter,
        }
      : null,
    bookTypeFilter !== "all"
      ? {
          id: "bookType",
          label: `Type: ${bookTypeLabel(bookTypeFilter)}`,
          onRemove: () => {
            setBookTypeFilter("all");
            setPage(1);
          },
        }
      : null,
    subjectFilter
      ? {
          id: "subject",
          label: `Subject: ${subjectFilter}`,
          onRemove: () => {
            setSubjectFilter("");
            setPage(1);
          },
        }
      : null,
    awardFilter
      ? {
          id: "award",
          label: `Award: ${awardOptions.find((award) => award.id === awardFilter)?.shortName ?? awardOptions.find((award) => award.id === awardFilter)?.name ?? awardFilter}`,
          onRemove: () => {
            setAwardFilter("");
            setPage(1);
          },
        }
      : null,
    publisherFilter
      ? {
          id: "publisher",
          label: `Publisher: ${publisherOptions.find((publisher) => publisher.id === publisherFilter)?.name ?? publisherFilter}`,
          onRemove: () => {
            setPublisherFilter("");
            setPage(1);
          },
        }
      : null,
    metadataFilter !== "all"
      ? {
          id: "metadata",
          label: `Metadata: ${metadataFilterLabels[metadataFilter]}`,
          onRemove: () => {
            setMetadataFilter("all");
            setPage(1);
          },
        }
      : null,
  ].filter(Boolean) as Array<{ id: string; label: string; onRemove: () => void }>;
  const semanticActive = mode === "semantic" && semanticQuery.trim().length >= 3;
  const hasPendingSemanticQuery = mode === "semantic" && query.trim() !== semanticQuery.trim();
  const semanticSearchPending = semanticActive && (
    semanticSearch.loading
    || semanticSearch.query !== semanticQuery.trim()
    || semanticSearch.diagnostics?.retrievalMode !== retrievalMode
  );
  const semanticCandidateCount = semanticSearch.diagnostics?.candidateBookCount;
  const semanticResultCount = semanticSearch.diagnostics?.resultCount;
  const resultContext = semanticSearchPending
    ? `${regionLabel(region)} awards · Searching the semantic index by meaning`
    : semanticActive && semanticCandidateCount !== undefined && semanticResultCount !== undefined
      ? `${regionLabel(region)} awards · Sorted by ${retrievalMode === "direct" ? "direct embedding similarity" : "meaning match"} · Top ${semanticResultCount.toLocaleString()} of ${semanticCandidateCount.toLocaleString()} candidate books`
      : `${regionLabel(region)} awards · ${topicFilter ? `Topic: ${titleCaseLabel(topicFilter)} · ` : ""}Sorted by ${bookSortLabels[sortKey].toLowerCase()} · ${totalRows.toLocaleString()} books${hasActiveFilters ? " · filtered" : ""}`;
  const semanticConceptLine = semanticActive && semanticSearch.interpretation
    ? [
        semanticCoreConcepts(semanticSearch.interpretation).slice(0, 3).join(", "),
        semanticAdventurousConcepts(semanticSearch.interpretation).slice(0, 1).join(", "),
        semanticSearch.interpretation.namedFigures?.slice(0, 2).join(", "),
        semanticSearch.interpretation.namedPlaces?.slice(0, 2).join(", "),
        semanticSearch.interpretation.publicationDateIntent && semanticSearch.interpretation.publicationDateIntent !== "none"
          ? `${semanticSearch.interpretation.publicationDateMode === "filter" ? "required" : "favored"} ${semanticSearch.interpretation.publicationDateIntent} publications${semanticSearch.interpretation.publicationYearCutoff ? ` (${semanticSearch.interpretation.publicationDateIntent === "older" ? "before" : "after"} ${semanticSearch.interpretation.publicationYearCutoff})` : ""}`
          : "",
        semanticSearch.interpretation.bookTypeIntent === "fiction" || semanticSearch.interpretation.bookTypeIntent === "nonfiction"
          ? `${semanticSearch.interpretation.bookTypeIntent} only`
          : "",
        semanticSearch.interpretation.subjects.slice(0, 2).join(", "),
      ].filter(Boolean).join(" · ")
    : "";
  const semanticListDraft: SemanticListDraft | null = remoteSemanticReady && semanticSearch.results.length
    ? {
        diagnostics: {
          candidateBookCount: semanticSearch.diagnostics?.candidateBookCount,
          embeddingModel: semanticSearch.diagnostics?.embeddingModel,
          indexGeneratedAt: semanticSearch.diagnostics?.indexGeneratedAt,
          interpretationModel: semanticSearch.diagnostics?.interpretationModel,
          queryExpansionModel: semanticSearch.diagnostics?.queryExpansionModel,
          retrievalMode: semanticSearch.diagnostics?.retrievalMode,
          resultCount: semanticSearch.diagnostics?.resultCount,
          usedModelInterpretation: semanticSearch.diagnostics?.usedModelInterpretation,
        },
        filters: {
          awardIds: selectedAwardIds.length ? selectedAwardIds : undefined,
          awardLabel: awardFilter
            ? awardOptions.find((award) => award.id === awardFilter)?.shortName ?? awardOptions.find((award) => award.id === awardFilter)?.name
            : undefined,
          metadata: metadataFilter,
          publisherId: publisherFilter || undefined,
          publisherLabel: publisherFilter ? publisherOptions.find((publisher) => publisher.id === publisherFilter)?.name : undefined,
          region,
          subject: subjectFilter || undefined,
          topic: topicFilter || undefined,
        },
        interpretation: semanticSearch.interpretation,
        query: semanticQuery,
        results: semanticSearch.results.map((result) => ({ bookId: result.bookId, score: result.score })),
      }
    : null;

  return (
    <>
    <BrowseTrailWriter label="this list" slugs={trailSlugs} />
    <section className={`mx-auto ${wideLayout ? "max-w-[86rem] min-[1440px]:max-w-[96rem] min-[1800px]:max-w-[118rem]" : "max-w-7xl"} px-4 sm:px-6 lg:px-8 ${compactHeader ? "pb-10" : wideLayout ? "py-4" : "py-10"}`}>
      <div className={`mx-auto mb-6 grid max-w-7xl gap-8 lg:items-center ${wideLayout ? "min-[1345px]:px-8" : ""} ${compactHeader ? "lg:grid-cols-[minmax(0,1fr)_minmax(24rem,0.9fr)]" : "lg:grid-cols-[0.86fr_1fr]"}`}>
        <div>
          {title === null ? null : (
            <>
              <h1 className="font-[var(--font-serif)] text-4xl font-light leading-tight sm:text-5xl">{title}</h1>
            </>
          )}
          {deck ? <p className={`${title === null ? "" : "mt-4 sm:mt-5"} max-w-2xl font-[var(--font-serif)] text-lg font-light leading-7 muted sm:text-xl sm:leading-8`}>{deck}</p> : null}
          {secondaryDeck ? <p className="mt-3 max-w-2xl text-sm leading-6 muted">{secondaryDeck}</p> : null}
        </div>
        <div className={`grid gap-3 ${compactHeader ? "lg:justify-self-end lg:w-full lg:max-w-3xl" : ""}`}>
          <div className="subjects-search focus-within:border-[var(--ink)]">
            <Search size={18} className="muted" />
            <input
              className="min-w-0 flex-1 bg-transparent px-1 text-base outline-none placeholder:text-[var(--muted)]"
              maxLength={600}
              placeholder={mode === "semantic" ? "Describe a theme, project, era, or mood..." : "Search title, author, award, subject, imprint..."}
              value={query}
              onChange={(event) => {
                const nextQuery = event.target.value;
                setQuery(nextQuery);
                if (mode === "semantic" && !nextQuery.trim()) setSemanticQuery("");
                setPage(1);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && mode === "semantic") {
                  event.preventDefault();
                  submitSemanticQuery();
                }
              }}
            />
            {query || semanticQuery ? (
              <button
                aria-label="Clear search"
                className="focus-ring grid h-8 w-8 shrink-0 place-items-center rounded-full text-[var(--muted)] transition hover:bg-[var(--panel)] hover:text-[var(--ink)]"
                onClick={clearQuery}
                type="button"
              >
                <X size={14} />
              </button>
            ) : null}
            {mode === "semantic" && query.trim() ? (
              <button
                aria-label="Run meaning search"
                className={`semantic-submit focus-ring inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-3 text-xs ${hasPendingSemanticQuery ? "semantic-submit-ready" : ""}`}
                disabled={!query.trim() || !hasPendingSemanticQuery}
                onClick={submitSemanticQuery}
                type="button"
              >
                Enter
                <CornerDownLeft size={13} />
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 px-1 font-[var(--font-mono)] text-xs">
            <span className="grid gap-1 muted">
              <span>{resultContext}</span>
              {hasPendingSemanticQuery && query.trim() ? <span>Press Enter to search this phrase.</span> : null}
              {semanticActive && !semanticSearchPending ? (
                <span className="semantic-method-line">
                  <span className="text-[var(--ink)]">
                    {retrievalMode === "direct"
                      ? `${retrievalOverride ? "" : "Auto · "}Direct embedding · exact query, no interpretation`
                      : semanticConceptLine
                        ? `${retrievalOverride ? "" : "Auto · "}Interpreted as ${semanticConceptLine}`
                        : `${retrievalOverride ? "" : "Auto · "}Expanded semantic retrieval`}
                  </span>
                  <button
                    className="semantic-method-toggle focus-ring"
                    onClick={() => setSemanticRetrievalMode(retrievalMode === "direct" ? "expanded" : "direct")}
                    type="button"
                  >
                    {retrievalMode === "direct" ? "Use expanded" : "Try direct"}
                  </button>
                  {retrievalOverride ? (
                    <button
                      className="semantic-method-toggle focus-ring"
                      onClick={() => setSemanticRetrievalMode(null)}
                      type="button"
                    >
                      Auto
                    </button>
                  ) : null}
                </span>
              ) : null}
              {semanticListDraft && !semanticSearchPending ? <ShareResultsButton draft={semanticListDraft} /> : null}
              {semanticActive && semanticSearch.error ? <span className="text-[var(--accent)]">{semanticSearch.error} Showing keyword fallback.</span> : null}
              {semanticActive && semanticSearch.warning ? <span>{semanticSearch.warning}</span> : null}
            </span>
            <div className={`items-center gap-2 ${showDenseCatalogControls ? "hidden" : "flex"}`}>
              {semanticActive && !semanticSearchPending && semanticSearch.diagnostics ? (
                <button className="semantic-detail-button focus-ring inline-flex items-center gap-2" onClick={() => setShowSemanticDetails(true)} type="button">
                  <Info size={13} />
                  How this worked
                </button>
              ) : null}
              {!showDenseCatalogControls && semanticListDraft ? <SemanticListActions draft={semanticListDraft} /> : null}
              <SearchModeSelect className="semantic-mode-select" onChange={setMode} value={mode} />
              {hasActiveFilters ? (
                <button className="filter-chip focus-ring inline-flex items-center gap-2 px-3 py-1.5 text-[var(--ink)]" onClick={resetFilters} type="button">
                  Clear
                  <X size={12} />
                </button>
              ) : null}
              <button
                aria-expanded={showOptions}
                className="filter-action focus-ring inline-flex items-center gap-2 px-3 py-2"
                onClick={() => setShowOptions((value) => !value)}
                type="button"
              >
                <SlidersHorizontal size={14} />
                {showOptions ? "Hide options" : "More options"}
                <ChevronDown className={`transition ${showOptions ? "rotate-180" : ""}`} size={13} />
              </button>
            </div>
          </div>
      {showOptions && !showDenseCatalogControls ? (
            <div className="panel hidden rounded-[2px] border hairline p-4 shadow-[0_14px_32px_color-mix(in_srgb,var(--ink)_4%,transparent)] md:block">
              <div className="filter-group border-b hairline pb-3 font-[var(--font-mono)] text-xs">
                <span className="filter-label mr-1">Awards</span>
                {(["all", "us", "international"] as const).map((item) => (
                  <button
                    key={item}
                    className={`filter-chip focus-ring inline-flex items-center gap-1 px-3 py-2 ${region === item ? "segment-button-active" : ""}`}
                    onClick={() => setRegion(item)}
                    type="button"
                  >
                    {regionLabel(item)}
                  </button>
                ))}
              </div>
              <div className="filter-group border-b hairline py-3 font-[var(--font-mono)] text-xs">
                <span className="filter-label mr-1">Language</span>
                {(["english", "all"] as const).map((item) => (
                  <button
                    key={item}
                    className={`filter-chip focus-ring inline-flex items-center gap-1 px-3 py-2 ${language === item ? "segment-button-active" : ""}`}
                    onClick={() => setLanguage(item)}
                    type="button"
                  >
                    {languageFilterLabel(item)}
                  </button>
                ))}
              </div>
              <div className="filter-group border-b hairline py-3 font-[var(--font-mono)] text-xs">
                <span className="filter-label mr-1">Sort</span>
                {(["score", "wins", "lists", "year", "title", "author", "imprint", "publisher"] as BookSortKey[]).map((key) => (
                  <button
                    key={key}
                    className={`filter-chip focus-ring inline-flex items-center gap-1 px-3 py-2 capitalize ${sortKey === key ? "segment-button-active" : ""}`}
                    onClick={() => {
                      setSortKey(key);
                      setPage(1);
                    }}
                    type="button"
                  >
                    {bookSortLabels[key]}
                    {sortKey === key ? <ChevronDown size={12} /> : null}
                  </button>
                ))}
              </div>
              <div className="mt-3 grid gap-3 font-[var(--font-mono)] text-xs sm:grid-cols-2 xl:grid-cols-4">
                <FilterSelect
                  label="Subject"
                  value={subjectFilter}
                  onChange={(value) => {
                    setSubjectFilter(value);
                    setPage(1);
                  }}
                  options={catalogSubjectOptions}
                />
                <FilterSelect
                  label="Award"
                  value={awardFilter}
                  onChange={(value) => {
                    setAwardFilter(value);
                    setPage(1);
                  }}
                  options={awardOptions.map((award) => ({ value: award.id, label: award.shortName ?? award.name }))}
                />
                <FilterSelect
                  label="Publisher"
                  value={publisherFilter}
                  onChange={(value) => {
                    setPublisherFilter(value);
                    setPage(1);
                  }}
                  options={publisherOptions.map((publisher) => ({ value: publisher.id, label: publisher.name }))}
                />
                <FilterSelect
                  label="Metadata"
                  value={metadataFilter}
                  onChange={(value) => {
                    setMetadataFilter(value as MetadataFilter);
                    setPage(1);
                  }}
                  options={[
                    { value: "complete", label: "Complete basics" },
                    { value: "missing", label: "Missing basics" },
                    { value: "has_cover", label: "Has cover" },
                    { value: "missing_cover", label: "Missing cover" },
                    { value: "missing_publisher", label: "Missing publisher" },
                  ]}
                />
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {showDenseCatalogControls ? (
        <div className="filter-toolbar mx-auto mb-3 grid max-w-7xl gap-2 border-y hairline px-1 py-2 font-[var(--font-mono)] text-xs min-[1345px]:px-2 lg:grid-cols-[auto_minmax(13rem,1fr)_auto] lg:items-center">
          <div className="filter-group">
            <span className="filter-label">Award geography</span>
            <div className="segmented-control">
              {(["all", "us", "international"] as const).map((item) => (
                <button
                  className={`segment-button focus-ring min-w-20 shrink-0 whitespace-nowrap ${region === item ? "segment-button-active" : ""}`}
                  key={item}
                  onClick={() => setRegion(item)}
                  type="button"
                >
                  {regionLabel(item)}
                </button>
              ))}
            </div>
          </div>
          <InlineFilterSelect
            label="Subject"
            value={subjectFilter}
            onChange={(value) => {
              setSubjectFilter(value);
              setPage(1);
            }}
            options={catalogSubjectOptions}
          />
          <div className="flex flex-wrap items-center justify-start gap-2 lg:justify-end">
            {semanticActive && !semanticSearchPending && semanticSearch.diagnostics ? (
              <button
                aria-label="How this meaning search worked"
                className="semantic-help-button focus-ring"
                onClick={() => setShowSemanticDetails(true)}
                title="How this meaning search worked"
                type="button"
              >
                <span aria-hidden="true">?</span>
              </button>
            ) : null}
            {semanticListDraft ? <SemanticListActions draft={semanticListDraft} /> : null}
            <SearchModeSelect className="semantic-mode-select" onChange={setMode} value={mode} />
            <button
              aria-expanded={showOptions}
              className="filter-action focus-ring inline-flex items-center gap-2 px-3 py-1.5"
              onClick={() => setShowOptions((value) => !value)}
              type="button"
            >
              <SlidersHorizontal size={14} />
              {showOptions ? "Hide filters" : "More filters"}
              <ChevronDown className={`transition ${showOptions ? "rotate-180" : ""}`} size={13} />
            </button>
          </div>
        </div>
      ) : null}

      {showSemanticDetails && semanticSearch.diagnostics ? (
        <SemanticDetailsModal
          diagnostics={semanticSearch.diagnostics}
          interpretation={semanticSearch.interpretation}
          onClose={() => setShowSemanticDetails(false)}
          query={semanticQuery}
        />
      ) : null}

      {showOptions && showDenseCatalogControls ? (
        <div className="panel mx-auto mb-4 hidden max-w-7xl border hairline p-4 shadow-[0_14px_32px_color-mix(in_srgb,var(--ink)_4%,transparent)] min-[1345px]:px-5 md:block">
          <div className="grid gap-3 font-[var(--font-mono)] text-xs sm:grid-cols-2 xl:grid-cols-3">
            <SearchableSelect
              allLabel="All awards"
              label="Award"
              onChange={(value) => {
                setAwardFilter(value);
                setPage(1);
              }}
              options={awardOptions.map((award) => ({ value: award.id, label: award.shortName ?? award.name }))}
              value={awardFilter}
            />
            <SearchableSelect
              allLabel="All publishers"
              label="Publisher"
              onChange={(value) => {
                setPublisherFilter(value);
                setPage(1);
              }}
              options={publisherOptions.map((publisher) => ({ value: publisher.id, label: publisher.name }))}
              value={publisherFilter}
            />
            <label className="grid gap-1.5">
              <span className="uppercase tracking-[0.16em] muted">Book Type</span>
              <select
                className="filter-select focus-ring font-sans normal-case tracking-normal"
                onChange={(event) => {
                  setBookTypeFilter(normalizeBookTypeFilter(event.target.value));
                  setPage(1);
                }}
                value={bookTypeFilter}
              >
                <option value="all">All book types</option>
                <option value="nonfiction">Nonfiction</option>
                <option value="fiction">Fiction</option>
              </select>
            </label>
            <label className="grid gap-1.5">
              <span className="uppercase tracking-[0.16em] muted">Language</span>
              <select
                className="filter-select focus-ring font-sans normal-case tracking-normal"
                onChange={(event) => {
                  setLanguage(event.target.value === "all" ? "all" : "english");
                  setPage(1);
                }}
                value={language}
              >
                <option value="english">Available in English</option>
                <option value="all">All languages, including untranslated</option>
              </select>
            </label>
            <FilterSelect
              allLabel="All metadata"
              label="Metadata"
              value={metadataFilter}
              onChange={(value) => {
                setMetadataFilter((value || "all") as MetadataFilter);
                setPage(1);
              }}
              options={[
                { value: "complete", label: "Complete basics" },
                { value: "missing", label: "Missing basics" },
                { value: "has_cover", label: "Has cover" },
                { value: "missing_cover", label: "Missing cover" },
                { value: "missing_publisher", label: "Missing publisher" },
              ]}
            />
          </div>
        </div>
      ) : null}

      {showOptions && wideLayout ? (
        <MobileCatalogFilterSheet
          awardOptions={awardOptions}
          awardFilter={awardFilter}
          catalogSubjectOptions={catalogSubjectOptions}
          metadataFilter={metadataFilter}
          onClose={() => setShowOptions(false)}
          onAwardChange={(value) => {
            setAwardFilter(value);
            setPage(1);
          }}
          onMetadataChange={(value) => {
            setMetadataFilter(value);
            setPage(1);
          }}
          onPublisherChange={(value) => {
            setPublisherFilter(value);
            setPage(1);
          }}
          onRegionChange={setRegion}
          onSortChange={(value) => {
            setSortKey(value);
            setPage(1);
          }}
          onSubjectChange={(value) => {
            setSubjectFilter(value);
            setPage(1);
          }}
          publisherFilter={publisherFilter}
          publisherOptions={publisherOptions}
          region={region}
          semanticActive={semanticActive}
          sortKey={sortKey}
          subjectFilter={subjectFilter}
        />
      ) : null}

      {showStickyCatalogSummary ? (
        <div className="catalog-sticky-summary hidden md:flex">
          <span className="plain-number text-[var(--ink)]">{totalRows.toLocaleString()}</span>
          <span>{totalRows === 1 ? "book" : "books"}</span>
          {activeFilterChips.slice(0, 2).map((chip) => (
            <button className="catalog-sticky-chip focus-ring" key={chip.id} onClick={chip.onRemove} type="button">
              {chip.label}
              <X size={11} />
            </button>
          ))}
          {activeFilterChips.length > 2 ? <span>+{activeFilterChips.length - 2} filters</span> : null}
          <button className="catalog-sticky-filter focus-ring" onClick={() => setShowOptions(true)} type="button">
            <SlidersHorizontal size={13} />
            Filters
          </button>
        </div>
      ) : null}

      <div className="border hairline panel" ref={catalogPanelRef}>
        <div className={`flex flex-col gap-2 border-b hairline px-3 py-1.5 font-[var(--font-mono)] text-xs md:flex-row md:items-center md:justify-between`}>
          <div className="flex items-center gap-2 muted">
            <span>
              <span className="plain-number text-[var(--ink)]">{pageSize}</span> per page
            </span>
            {topicFilter ? (
              <button
                className="filter-chip focus-ring inline-flex items-center gap-2 px-3 py-2"
                onClick={clearTopicFilter}
                type="button"
              >
                {titleCaseLabel(topicFilter)}
                <X size={12} />
              </button>
            ) : null}
            {hasActiveFilters ? (
              <button className="filter-action focus-ring inline-flex items-center gap-2 px-3 py-2" onClick={resetFilters}>
                Clear filters
                <X size={12} />
              </button>
            ) : null}
          </div>
          <div className="hidden items-center gap-3 muted md:flex">
            <div className="flex items-center gap-2">
              <span>Density</span>
              <div className="density-control" role="group" aria-label="Row density">
                {([
                  { value: "compact", label: "High density" },
                  { value: "normal", label: "Standard density" },
                  { value: "roomy", label: "Roomy density" },
                ] as const).map(({ value, label }) => (
                  <button
                    aria-label={label}
                    className={`density-button focus-ring ${density === value ? "density-button-active" : ""}`}
                    key={value}
                    onClick={() => setDensity(value)}
                    title={label}
                    type="button"
                  >
                    <DensityIcon density={value} />
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
        {activeFilterChips.length ? (
          <div className={`flex flex-wrap items-center gap-2 border-b hairline px-4 py-3 font-[var(--font-mono)] text-xs`}>
            <span className="mr-1 uppercase tracking-[0.16em] muted">Filters</span>
            {activeFilterChips.map((chip) => (
              <button
                className="filter-chip focus-ring inline-flex max-w-[24rem] items-center gap-2 px-3 py-1.5"
                key={chip.id}
                onClick={chip.onRemove}
                title={chip.label}
                type="button"
              >
                <span className="truncate">{chip.label}</span>
                <X className="shrink-0" size={12} />
              </button>
            ))}
          </div>
        ) : null}
        {semanticSearchPending ? (
          <SemanticLoadingState query={semanticQuery} skeleton />
        ) : remoteLoading ? (
          <CatalogLoadingState />
        ) : remoteError ? (
          <div className="px-4 py-12 text-center" role="alert">
            <p className="text-lg">The catalog could not be updated.</p>
            <p className="mt-2 text-sm muted">{remoteError}</p>
          </div>
        ) : rows.length === 0 ? (
          <div className="px-4 py-16 text-center">
            <p className="text-lg">No books match the current view.</p>
            <p className="mt-2 text-sm muted">Try clearing a filter or broadening the search.</p>
            <EmptyResultSuggestions
              mode={mode}
              onPickSubject={browseSubjectInstead}
              onRetryInMode={retryInMode}
              query={query.trim()}
              subjects={catalogSubjectOptions}
            />
            {hasActiveFilters ? (
              <button className="filter-action focus-ring mt-5 inline-flex items-center gap-2 px-4 py-3 text-sm" onClick={resetFilters} type="button">
                Clear filters
                <X size={14} />
              </button>
            ) : null}
          </div>
        ) : (
          <>
            <div className="grid md:hidden">
                  {rows.map((book, index) => (
                    <BookMobileCard
                      book={book}
                      isSelected={activeBookId === book.id}
                      key={book.id}
                      onOpen={() => openBook(book)}
                      onOpenLink={(event) => openBookFromLink(event, book)}
                      onToggleShelf={(event) => void toggleShelf(event, book)}
                      region={region}
                      shelfExpanded={expandedShelfBookId === book.id}
                      shelfLoading={shelfLoadingBookId === book.id}
                      shelfNeighborhood={shelfNeighborhoods[book.id] ?? undefined}
                      style={{ animationDelay: `${Math.min(index * 10, 100)}ms` }}
                    />
                  ))}
            </div>
            <div className="catalog-table-scroll-shell hidden md:block">
              <div className="catalog-table-scroll overflow-x-auto">
              <table className={`catalog-table w-full ${tableMinWidth} table-fixed border-collapse text-left`}>
                <colgroup>
                  <col className="w-[5%]" />
                  <col className="w-[26%]" />
                  <col className="w-[12%]" />
                  <col className="hidden w-[12%] xl:table-column" />
                  <col className="w-[5%]" />
                  <col className="w-[5%]" />
                  <col className="w-[5%]" />
                  <col className="hidden w-[12%] xl:table-column" />
                  <col className="hidden w-[18%] xl:table-column" />
                </colgroup>
                <thead className="bg-[var(--panel)] font-[var(--font-mono)] text-[0.68rem] uppercase tracking-[0.11em] muted">
                  <tr className="border-b hairline">
                    {([
                      ["Year", "year"],
                      ["Title", "title"],
                      ["Author", "author"],
                      ["Subject", "subject"],
                      ["Score", "score"],
                      ["Wins", "wins"],
                      ["Lists", "lists"],
                      ["Imprint", "imprint"],
                      ["Publisher", "publisher"],
                    ] as [string, BookSortKey][]).map(([heading, key]) => (
                      <th className={`px-3 py-3 align-bottom font-normal ${key === "subject" || key === "imprint" || key === "publisher" ? "hidden xl:table-cell" : ""}`} key={heading}>
                        <button
                          className={`focus-ring inline-flex items-center gap-1 transition hover:text-[var(--ink)] ${
                            sortKey === key ? "text-[var(--ink)]" : ""
                          }`}
                          disabled={semanticActive}
                          onClick={() => {
                            setSortKey(key);
                            setPage(1);
                          }}
                          type="button"
                        >
                          {heading}
                          {!semanticActive ? (sortKey === key ? <ChevronDown size={10} /> : <ChevronsUpDown size={10} />) : null}
                        </button>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((book, index) => {
                    const stats = bookRecognition(book, region);
                    const imprint = book.imprint ?? "";
                    const publisher = book.publisher ?? "";
                    const displayYear = book.publicationYear ?? stats.firstRecognitionYear ?? book.firstRecognitionYear;
                    const shelfExpanded = expandedShelfBookId === book.id;
                    const shelfNeighborhood = shelfNeighborhoods[book.id];
                    return (
                      <Fragment key={book.id}>
                        <tr
                          className={`book-table-row fade-up cursor-pointer border-b hairline text-sm transition hover:bg-[var(--accent-soft)] ${
                            activeBookId === book.id ? "book-table-row-active" : ""
                          }`}
                          style={{ animationDelay: `${Math.min(index * 10, 100)}ms` }}
                          onClick={() => openBook(book)}
                        >
                          <td className={`plain-number px-3 ${rowPadding} text-xs`}>{displayYear ?? "-"}</td>
                          <td className={`px-3 ${rowPadding}`}>
                            <div className="book-title-with-shelf">
                              <Link
                                aria-label={`Open ${bookDisplayTitle(book, language)}`}
                                className={`focus-ring w-full items-center text-left transition hover:text-[var(--accent)] ${
                                  showRowCovers ? (density === "roomy" ? "grid grid-cols-[3rem_1fr] gap-3.5" : "grid grid-cols-[2.35rem_1fr] gap-3") : "block"
                                }`}
                                href={`/books/${book.slug}`}
                                onClick={(event) => openBookFromLink(event, book)}
                                title={book.title}
                              >
                                {showRowCovers ? <BookRowCover book={book} size={coverSize} /> : null}
                                <span className="block min-w-0">
                                  <span className="book-catalog-title text-base">
                                    {bookDisplayTitle(book, language)}
                                    {bookOriginalTitleAside(book, language) ? (
                                      <span className="ml-1.5 muted text-xs italic">
                                        ({bookOriginalTitleAside(book, language)})
                                      </span>
                                    ) : null}
                                  </span>
                                  {density !== "compact" ? (
                                    <BookHeadline className="mt-0.5" headline={bookHeadline(book, region)} />
                                  ) : null}
                                </span>
                              </Link>
                              {book.hasLibraryShelfPlacement ? (
                                <button
                                  aria-controls={`catalog-shelf-${book.id}`}
                                  aria-expanded={shelfExpanded}
                                  aria-label={`${shelfExpanded ? "Close" : "Browse"} the library shelf around ${book.title}`}
                                  className="catalog-shelf-toggle focus-ring"
                                  onClick={(event) => void toggleShelf(event, book)}
                                  type="button"
                                >
                                  <BookOpen aria-hidden="true" size={13} />
                                  Shelf
                                </button>
                              ) : null}
                            </div>
                          </td>
                          <td className={`px-3 ${rowPadding}`}>
                            <AuthorLinks authors={book.authors} />
                          </td>
                          <td className={`hidden px-3 xl:table-cell ${rowPadding}`}>
                            <BookPrimarySubject book={book} />
                          </td>
                          <td className={`plain-number px-3 ${rowPadding} text-xs`}>{stats.score}</td>
                          <td className={`plain-number px-3 ${rowPadding} text-xs`}><WinsCount majorWins={stats.majorWins} wins={stats.wins} /></td>
                          <td className={`plain-number px-3 ${rowPadding} text-xs`}>{stats.lists}</td>
                          <td className={`hidden px-3 xl:table-cell ${rowPadding}`}>
                            <span className={`line-clamp-2 ${imprint ? "" : "book-missing-value"}`}>{imprint || "Unknown"}</span>
                          </td>
                          <td className={`hidden px-3 xl:table-cell ${rowPadding}`}>
                            <span className={`line-clamp-2 ${publisher ? "" : "book-missing-value"}`}>{publisher || "Not yet sourced"}</span>
                          </td>
                        </tr>
                        {shelfExpanded ? (
                          <tr className="catalog-shelf-expanded-row" id={`catalog-shelf-${book.id}`}>
                            <td colSpan={9}>
                              {shelfLoadingBookId === book.id ? (
                                <p className="catalog-shelf-status" role="status">Finding the neighboring books…</p>
                              ) : shelfNeighborhood ? (
                                <ShelfNeighborhood mode="inline" neighborhood={shelfNeighborhood} />
                              ) : (
                                <p className="catalog-shelf-status">A shelf neighborhood is not available for this record.</p>
                              )}
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </div>
          </>
        )}
        <div className={`flex flex-col gap-3 border-t hairline px-4 py-3 font-[var(--font-mono)] text-xs muted md:flex-row md:items-center md:justify-between ${semanticSearchPending || remoteLoading ? "hidden" : ""}`}>
          <p>
            {totalRows > 0 ? (
              <>
                Showing <span className="plain-number">{(safePage - 1) * pageSize + 1}-{Math.min(safePage * pageSize, totalRows)}</span> of <span className="plain-number">{totalRows.toLocaleString()}</span> books
              </>
            ) : (
              "No matching books"
            )}
          </p>
          <p className="hidden md:block">{resultContext}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="focus-ring touch-target grid h-8 w-8 place-items-center border hairline transition hover:bg-[var(--panel)] disabled:opacity-40"
              disabled={safePage === 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
            >
              <ChevronLeft size={14} />
            </button>
            {totalRows > 0 ? pageNumbers.map((value, index) =>
              value === "ellipsis" ? (
                <span className="px-2" key={`ellipsis-${index}`}>...</span>
              ) : (
                <button
                  className={`focus-ring touch-target plain-number grid h-8 w-8 place-items-center border hairline transition ${
                    safePage === value ? "bg-[var(--ink)] text-[var(--paper)]" : "hover:bg-[var(--panel)]"
                  }`}
                  key={value}
                  onClick={() => setPage(value)}
                >
                  {value}
                </button>
              ),
            ) : null}
            <button
              className="focus-ring touch-target grid h-8 w-8 place-items-center border hairline transition hover:bg-[var(--panel)] disabled:opacity-40"
              disabled={safePage === totalPages}
              onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        </div>
      </div>
    </section>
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

function paginationRange(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) return Array.from({ length: total }, (_, index) => index + 1);
  const pages = new Set([1, total, current, current - 1, current + 1].filter((value) => value >= 1 && value <= total));
  const sorted = [...pages].sort((a, b) => a - b);
  const output: Array<number | "ellipsis"> = [];
  for (const value of sorted) {
    const previous = output[output.length - 1];
    if (typeof previous === "number" && value - previous > 1) output.push("ellipsis");
    output.push(value);
  }
  return output;
}

function searchParamsMode(value: string | null): "keyword" | "semantic" {
  return value === "keyword" ? "keyword" : "semantic";
}

function searchParamsQueryExpansionModel(value: string | null): SemanticQueryExpansionModel {
  return value === DEFAULT_REASONING_MODEL || value === ALTERNATE_REASONING_MODEL || value === "gemini-3.5-flash"
    ? value
    : DEFAULT_REASONING_MODEL;
}

function searchParamsRetrievalMode(value: string | null): SemanticRetrievalMode | null {
  return value === "direct" || value === "expanded" ? value : null;
}

function CatalogSubjectPill({
  subject,
  onClick,
}: {
  subject: string;
  onClick: React.MouseEventHandler<HTMLAnchorElement>;
}) {
  const subjectSlug = rollupSubjectSlug(subject);
  return (
    <Link
      className={`subject-chip ${subjectChipClass(subject)} focus-ring rounded-full border hairline px-2.5 py-[0.22rem] text-[0.72rem]`}
      href={subjectSlug ? `/subjects/${subjectSlug}` : "/subjects"}
      onClick={onClick}
    >
      {rollupSubjectName(subject)}
    </Link>
  );
}

function BookRowCover({ book, size = "standard" }: { book: BrowseBookRow; size?: "standard" | "large" }) {
  const [imageFailed, setImageFailed] = useState(false);
  const className = `book-row-cover ${size === "large" ? "book-row-cover-large" : ""}`;
  if (book.thumbnailUrl && !imageFailed) {
    return (
      <span className={className} aria-hidden="true">
        <CoverImg loading="lazy" decoding="async" src={book.thumbnailUrl} onError={() => setImageFailed(true)} />
      </span>
    );
  }
  return (
    <span className={`${className} book-row-cover-placeholder`} aria-hidden="true">
      {book.title.charAt(0)}
    </span>
  );
}

function BookPrimarySubject({ book }: { book: BrowseBookRow }) {
  if (!book.primarySubject) {
    return <span className="book-missing-value">Unknown</span>;
  }
  return (
    <CatalogSubjectPill
      onClick={(event) => event.stopPropagation()}
      subject={book.primarySubject}
    />
  );
}

function BookMobileCard({
  book,
  isSelected,
  onOpen,
  onOpenLink,
  onToggleShelf,
  region,
  shelfExpanded,
  shelfLoading,
  shelfNeighborhood,
  style,
}: {
  book: BrowseBookRow;
  isSelected: boolean;
  onOpen: () => void;
  onOpenLink: (event: React.MouseEvent<HTMLAnchorElement>) => void;
  onToggleShelf: (event: React.MouseEvent<HTMLButtonElement>) => void;
  region: AwardRegionFilter;
  shelfExpanded: boolean;
  shelfLoading: boolean;
  shelfNeighborhood?: LibraryShelfNeighborhood;
  style?: React.CSSProperties;
}) {
  const stats = bookRecognition(book, region);
  const imprint = book.imprint ?? "";
  const displayYear = book.publicationYear ?? stats.firstRecognitionYear ?? book.firstRecognitionYear;
  const firstTopic = book.topics.find((topic) => topic !== book.primaryTopic) ?? book.primaryTopic ?? book.topics[0];

  return (
    <div
      className={`book-mobile-card book-mobile-card-compact fade-up border-b hairline px-4 py-3 text-left transition last:border-b-0 hover:bg-[var(--accent-soft)] ${
        isSelected ? "book-table-row-active" : ""
      }`}
      onClick={onOpen}
      onKeyDown={(event) => {
        if ((event.target as HTMLElement).closest("a, button")) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen();
        }
      }}
      role="button"
      style={style}
      tabIndex={0}
    >
      <span className="grid grid-cols-[3rem_minmax(0,1fr)] gap-x-3.5">
        <span className="row-span-2 pt-0.5">
          <BookRowCover book={book} size="large" />
        </span>
        <span className="min-w-0">
          <span className="flex items-start justify-between gap-3">
            <Link
              className="book-mobile-title focus-ring rounded-sm text-base font-medium leading-snug transition hover:text-[var(--accent)]"
              href={`/books/${book.slug}`}
              onClick={onOpenLink}
              title={book.title}
            >
              {book.title}
            </Link>
            <span className="shrink-0 pt-0.5 font-[var(--font-mono)] text-xs plain-number muted">{displayYear ?? ""}</span>
          </span>
          <AuthorLinks authors={book.authors} className="mt-0.5 text-sm leading-5 muted" />
          <BookHeadline className="mt-1" headline={bookHeadline(book, region)} />
          <span className="mt-0.5 flex min-w-0 items-baseline gap-x-2 font-[var(--font-mono)] text-[0.7rem] muted">
            {stats.wins > 0 ? (
              <WinsSummary majorWins={stats.majorWins} wins={stats.wins} />
            ) : null}
            {stats.lists > 0 ? (
              <span className="shrink-0"><span className="plain-number text-[var(--ink)]">{stats.lists}</span> {stats.lists === 1 ? "list" : "lists"}</span>
            ) : null}
            <span className="shrink-0"><span className="plain-number text-[var(--ink)]">{stats.score}</span> pts</span>
            {imprint ? <span className="min-w-0 truncate font-sans text-xs">· {imprint}</span> : null}
          </span>
        </span>
        <span className="col-start-2 mt-1.5 flex min-w-0 items-center gap-x-2 overflow-hidden">
          {book.primarySubject ? (
            <span className={`subject-chip ${subjectChipClass(book.primarySubject)} shrink-0 rounded-full border hairline px-2 py-[0.18rem] text-[0.68rem]`}>
              {rollupSubjectName(book.primarySubject)}
            </span>
          ) : null}
          {firstTopic ? (
            <span className={`topic-tag topic-tag-compact min-w-0 ${firstTopic === book.primaryTopic ? "topic-tag-primary" : ""}`}>
              <span className="min-w-0 truncate">{titleCaseLabel(firstTopic)}</span>
            </span>
          ) : null}
          {book.topics.length > 1 ? (
            <span className="plain-number shrink-0 text-[0.58rem] text-[var(--muted)]">+{Math.max(book.topics.length - 1, 0)}</span>
          ) : null}
        </span>
      </span>
      {book.hasLibraryShelfPlacement ? (
        <button
          aria-controls={`catalog-mobile-shelf-${book.id}`}
          aria-expanded={shelfExpanded}
          className="catalog-mobile-shelf-toggle focus-ring"
          onClick={onToggleShelf}
          type="button"
        >
          <BookOpen aria-hidden="true" size={13} />
          {shelfExpanded ? "Close shelf" : "Browse nearby on the shelf"}
        </button>
      ) : null}
      {shelfExpanded ? (
        <div
          className="catalog-mobile-shelf"
          id={`catalog-mobile-shelf-${book.id}`}
          onClick={(event) => event.stopPropagation()}
        >
          {shelfLoading ? (
            <p className="catalog-shelf-status" role="status">Finding the neighboring books…</p>
          ) : shelfNeighborhood ? (
            <ShelfNeighborhood mode="inline" neighborhood={shelfNeighborhood} />
          ) : (
            <p className="catalog-shelf-status">A shelf neighborhood is not available for this record.</p>
          )}
        </div>
      ) : null}
    </div>
  );
}

function BookSubjectTags({ book, interactive = true }: { book: BrowseBookRow; interactive?: boolean }) {
  return (
    <span className="grid max-w-full gap-2">
      {book.primarySubject ? (
        <span>
          {interactive ? (
            <CatalogSubjectPill
              onClick={(event) => event.stopPropagation()}
              subject={book.primarySubject}
            />
          ) : (
            <span className={`subject-chip ${subjectChipClass(book.primarySubject)} rounded-full border hairline px-2.5 py-[0.22rem] text-[0.72rem]`}>
              {rollupSubjectName(book.primarySubject)}
            </span>
          )}
        </span>
      ) : null}
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {book.topics.slice(0, 3).map((topic) =>
          interactive ? (
            <CatalogTopicTag
              isPrimary={topic === book.primaryTopic}
              key={topic}
              onClick={(event) => event.stopPropagation()}
              topic={topic}
            />
          ) : (
            <span className={`topic-tag topic-tag-compact ${topic === book.primaryTopic ? "topic-tag-primary" : ""}`} key={topic}>
              {titleCaseLabel(topic)}
            </span>
          ),
        )}
        {book.topics.length > 3 ? (
          <span className="plain-number text-[0.58rem] text-[var(--muted)]">+{book.topics.length - 3}</span>
        ) : null}
      </span>
    </span>
  );
}

function MobileCatalogFilterSheet({
  awardFilter,
  awardOptions,
  catalogSubjectOptions,
  metadataFilter,
  onAwardChange,
  onClose,
  onMetadataChange,
  onPublisherChange,
  onRegionChange,
  onSortChange,
  onSubjectChange,
  publisherFilter,
  publisherOptions,
  region,
  semanticActive,
  sortKey,
  subjectFilter,
}: {
  awardFilter: string;
  awardOptions: AwardOption[];
  catalogSubjectOptions: CatalogOption[];
  metadataFilter: MetadataFilter;
  onAwardChange: (value: string) => void;
  onClose: () => void;
  onMetadataChange: (value: MetadataFilter) => void;
  onPublisherChange: (value: string) => void;
  onRegionChange: (value: AwardRegionFilter) => void;
  onSortChange: (value: BookSortKey) => void;
  onSubjectChange: (value: string) => void;
  publisherFilter: string;
  publisherOptions: Array<{ id: string; name: string }>;
  region: AwardRegionFilter;
  semanticActive: boolean;
  sortKey: BookSortKey;
  subjectFilter: string;
}) {
  return (
    <div className="catalog-filter-sheet md:hidden" role="presentation">
      <button aria-label="Close filters" className="catalog-filter-sheet-backdrop" onClick={onClose} type="button" />
      <section aria-label="Catalog filters" aria-modal="true" className="catalog-filter-sheet-panel" role="dialog">
        <div className="catalog-filter-sheet-handle" aria-hidden="true" />
        <div className="flex items-center justify-between gap-4 border-b hairline pb-3">
          <div>
            <p className="filter-label">Books</p>
            <h2 className="mt-1 text-lg font-medium">Filters and sorting</h2>
          </div>
          <button aria-label="Close filters" className="focus-ring grid h-10 w-10 place-items-center border hairline" onClick={onClose} type="button">
            <X size={16} />
          </button>
        </div>
        <div className="grid gap-5 py-5">
          <div className="grid gap-2">
            <span className="filter-label">Award geography</span>
            <div className="segmented-control w-full">
              {(["all", "us", "international"] as const).map((item) => (
                <button className={`segment-button flex-1 ${region === item ? "segment-button-active" : ""}`} key={item} onClick={() => onRegionChange(item)} type="button">
                  {regionLabel(item)}
                </button>
              ))}
            </div>
          </div>
          <label className="grid gap-1.5">
            <span className="filter-label">Sort</span>
            <select className="filter-select focus-ring font-sans normal-case tracking-normal" disabled={semanticActive} onChange={(event) => onSortChange(event.target.value as BookSortKey)} value={sortKey}>
              {Object.entries(bookSortLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <div className="grid gap-3">
            <FilterSelect label="Subject" onChange={onSubjectChange} options={catalogSubjectOptions} value={subjectFilter} />
            <FilterSelect label="Award" onChange={onAwardChange} options={awardOptions.map((award) => ({ value: award.id, label: award.shortName ?? award.name }))} value={awardFilter} />
            <FilterSelect label="Publisher" onChange={onPublisherChange} options={publisherOptions.map((publisher) => ({ value: publisher.id, label: publisher.name }))} value={publisherFilter} />
            <FilterSelect
              label="Metadata"
              onChange={(value) => onMetadataChange(value as MetadataFilter)}
              options={Object.entries(metadataFilterLabels).filter(([value]) => value !== "all").map(([value, label]) => ({ value, label }))}
              value={metadataFilter}
            />
          </div>
        </div>
        <button className="filter-action focus-ring w-full px-4 py-3" onClick={onClose} type="button">Show results</button>
      </section>
    </div>
  );
}

function FilterSelect({
  allLabel,
  label,
  value,
  onChange,
  options,
}: {
  allLabel?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <label className="grid gap-1.5">
      <span className="uppercase tracking-[0.16em] muted">{label}</span>
      <select
        className="filter-select focus-ring font-sans normal-case tracking-normal"
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        <option value="">{allLabel ?? defaultAllOptionLabel(label)}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function InlineFilterSelect({
  allLabel,
  label,
  value,
  onChange,
  options,
}: {
  allLabel?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <label className="filter-group flex-nowrap">
      <span className="filter-label">{label}</span>
      <select
        className="filter-select focus-ring min-w-0 flex-1 font-sans normal-case tracking-normal"
        onChange={(event) => onChange(event.target.value)}
        value={value}
      >
        <option value="">{allLabel ?? defaultAllOptionLabel(label)}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function defaultAllOptionLabel(label: string) {
  const lower = label.toLowerCase();
  if (lower === "metadata") return "All metadata";
  return lower.endsWith("s") ? `All ${lower}` : `All ${lower}s`;
}

function SemanticDetailsModal({
  diagnostics,
  interpretation,
  onClose,
  query,
}: {
  diagnostics: SemanticSearchDiagnostics;
  interpretation: SemanticQueryInterpretation | null;
  onClose: () => void;
  query: string;
}) {
  const rankingTerms = diagnostics.rankingTerms?.slice(0, 18) ?? [];
  const indexDate = diagnostics.indexGeneratedAt ? new Date(diagnostics.indexGeneratedAt).toLocaleDateString() : "unknown";
  const directRetrieval = diagnostics.retrievalMode === "direct";
  return (
    <div className="semantic-details-overlay" role="presentation">
      <button aria-label="Close semantic search details" className="semantic-details-backdrop" onClick={onClose} type="button" />
      <section aria-modal="true" className="semantic-details-modal" role="dialog">
        <div className="flex items-start justify-between gap-4 border-b hairline pb-3">
          <div>
            <p className="filter-label">Semantic Search</p>
            <h2 className="mt-2 text-xl font-medium">How this search worked</h2>
          </div>
          <button aria-label="Close" className="focus-ring touch-target grid h-8 w-8 place-items-center border hairline transition hover:bg-[var(--panel)]" onClick={onClose} type="button">
            <X size={14} />
          </button>
        </div>
        <div className="mt-4 grid gap-4 text-sm leading-6">
          <p className="muted">
            {directRetrieval ? (
              <>
                The exact query <span className="text-[var(--ink)]">"{query.trim()}"</span> was embedded without interpretation and compared by
                cosine similarity against {` ${diagnostics.candidateBookCount?.toLocaleString() ?? "the filtered set of"} candidate books`} from a
                {` ${diagnostics.indexBookCount?.toLocaleString() ?? "local"}-book semantic index`}. No LLM expansion or hybrid reranking was applied.
              </>
            ) : (
              <>
                The query <span className="text-[var(--ink)]">"{query.trim()}"</span> was converted into an embedding query, compared against
                {` ${diagnostics.candidateBookCount?.toLocaleString() ?? "the filtered set of"} candidate books`} from a
                {` ${diagnostics.indexBookCount?.toLocaleString() ?? "local"}-book semantic index`}, then reranked with text, entities, topics,
                publication preferences, reading experience, and recognition signals.
              </>
            )}
          </p>
          <div className="semantic-details-grid">
            <DetailItem label="Embedding model" value={diagnostics.embeddingModel ?? "unknown"} />
            <DetailItem
              label="Query expansion"
              value={directRetrieval ? "Off — exact query" : diagnostics.usedModelInterpretation ? diagnostics.interpretationModel ?? "model assisted" : "local terms"}
            />
            <DetailItem label="Index date" value={indexDate} />
            <DetailItem label="Returned" value={`${diagnostics.resultCount?.toLocaleString() ?? 0} matches`} />
          </div>
          {interpretation ? (
            <div className="grid gap-2">
              <p className="filter-label">Expanded Intent</p>
              <p className="semantic-details-box">{interpretation.expandedQuery}</p>
            </div>
          ) : null}
          {interpretation && semanticCoreConcepts(interpretation).length ? (
            <div className="grid gap-2">
              <p className="filter-label">Core Concepts</p>
              <p className="semantic-details-box">{semanticCoreConcepts(interpretation).join(", ")}</p>
            </div>
          ) : null}
          {interpretation?.requiredConcepts?.length ? (
            <div className="grid gap-2">
              <p className="filter-label">Required Content</p>
              <p className="semantic-details-box">{interpretation.requiredConcepts.join(" · ")}</p>
            </div>
          ) : null}
          {interpretation && semanticAdventurousConcepts(interpretation).length ? (
            <div className="grid gap-2">
              <p className="filter-label">Adventurous Adjacent Concepts</p>
              <p className="semantic-details-box">{semanticAdventurousConcepts(interpretation).join(", ")}</p>
            </div>
          ) : null}
          {interpretation && ((interpretation.namedFigures?.length ?? 0) > 0 || (interpretation.namedPlaces?.length ?? 0) > 0) ? (
            <div className="grid gap-2">
              <p className="filter-label">Named Entities</p>
              <p className="semantic-details-box">
                {[
                  interpretation.namedFigures?.length ? `Figures: ${interpretation.namedFigures.join(", ")}` : "",
                  interpretation.namedPlaces?.length ? `Places: ${interpretation.namedPlaces.join(", ")}` : "",
                ].filter(Boolean).join(" · ")}
              </p>
            </div>
          ) : null}
          {interpretation?.publicationDateIntent && interpretation.publicationDateIntent !== "none" ? (
            <div className="grid gap-2">
              <p className="filter-label">Publication Preference</p>
              <p className="semantic-details-box">
                {interpretation.publicationDateMode === "filter" ? "Require" : "Favor"} {interpretation.publicationDateIntent} publications
                {interpretation.publicationYearCutoff ? ` ${interpretation.publicationDateIntent === "older" ? "before" : "after"} ${interpretation.publicationYearCutoff}` : ""}.
              </p>
            </div>
          ) : null}
          {interpretation?.bookTypeIntent === "fiction" || interpretation?.bookTypeIntent === "nonfiction" ? (
            <div className="grid gap-2">
              <p className="filter-label">Book Type</p>
              <p className="semantic-details-box">
                {diagnostics.bookTypeIntent === "any_fallback"
                  ? `Asked for ${interpretation.bookTypeIntent}, but too few matched the filters, so both are shown.`
                  : `Only ${interpretation.bookTypeIntent}.`}
              </p>
            </div>
          ) : null}
          {rankingTerms.length ? (
            <div className="grid gap-2">
              <p className="filter-label">Ranking Terms</p>
              <p className="semantic-details-box">{rankingTerms.join(", ")}</p>
            </div>
          ) : null}
          {diagnostics.embeddingInput ? (
            <details className="semantic-details-raw">
              <summary>Show exact embedding text</summary>
              <pre>{diagnostics.embeddingInput}</pre>
            </details>
          ) : null}
        </div>
      </section>
    </div>
  );
}

function EmptyResultSuggestions({
  mode,
  onPickSubject,
  onRetryInMode,
  query,
  subjects,
}: {
  mode: "keyword" | "semantic";
  onPickSubject: (subject: string) => void;
  onRetryInMode: (mode: "keyword" | "semantic") => void;
  query: string;
  subjects: CatalogOption[];
}) {
  if (!query) return null;
  const otherMode = mode === "semantic" ? "keyword" : "semantic";
  const related = subjectsMatchingQuery(query, subjects).slice(0, 4);
  return (
    <div className="empty-suggestions mx-auto mt-6 grid max-w-md justify-items-center gap-3">
      <button className="empty-suggestion-retry focus-ring touch-target" onClick={() => onRetryInMode(otherMode)} type="button">
        {otherMode === "semantic" ? "Search by meaning" : "Search for the exact words"} instead
      </button>
      {related.length ? (
        <div className="grid justify-items-center gap-2">
          <p className="filter-label">Or browse a related subject</p>
          <div className="flex flex-wrap justify-center gap-2">
            {related.map((subject) => (
              <button className="empty-suggestion-chip focus-ring touch-target" key={subject.value} onClick={() => onPickSubject(subject.value)} type="button">
                {subject.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function DetailItem({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="filter-label">{label}</p>
      <p className="mt-1 text-[var(--ink)]">{value}</p>
    </div>
  );
}

function matchesMetadataFilter(book: BrowseBookRow, filter: MetadataFilter) {
  const hasCompleteBasics = Boolean(book.hasIsbn && book.hasPageCount && book.hasCover && book.hasPublisher);
  if (filter === "all") return true;
  if (filter === "complete") return hasCompleteBasics;
  if (filter === "missing") return !hasCompleteBasics;
  if (filter === "has_cover") return book.hasCover;
  if (filter === "missing_cover") return !book.hasCover;
  if (filter === "missing_publisher") return !book.hasPublisher;
  return true;
}

function filterBookRowsByQuery(books: BrowseBookRow[], query: string) {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return books;
  const terms = normalized.split(/\s+/).filter(Boolean);
  return books.filter((book) => terms.every((term) => book.searchText.includes(term)));
}

function sortBookRows(books: BrowseBookRow[], sortKey: BookSortKey, region: AwardRegionFilter) {
  return [...books].sort((a, b) => {
    const aStats = bookRecognition(a, region);
    const bStats = bookRecognition(b, region);
    if (sortKey === "score") return compareBrowseBookRecognition(a, b, region);
    if (sortKey === "wins") return bStats.wins - aStats.wins || a.title.localeCompare(b.title);
    if (sortKey === "lists") return bStats.lists - aStats.lists || a.title.localeCompare(b.title);
    if (sortKey === "year") return (b.publicationYear ?? bStats.firstRecognitionYear ?? b.firstRecognitionYear ?? 0) - (a.publicationYear ?? aStats.firstRecognitionYear ?? a.firstRecognitionYear ?? 0) || a.title.localeCompare(b.title);
    if (sortKey === "author") return a.author.localeCompare(b.author) || a.title.localeCompare(b.title);
    if (sortKey === "imprint") return (a.imprint ?? "").localeCompare(b.imprint ?? "") || a.title.localeCompare(b.title);
    if (sortKey === "publisher") return (a.publisher ?? "").localeCompare(b.publisher ?? "") || a.title.localeCompare(b.title);
    if (sortKey === "subject") return rollupSubjectName(a.primarySubject ?? "").localeCompare(rollupSubjectName(b.primarySubject ?? "")) || a.title.localeCompare(b.title);
    return a.title.localeCompare(b.title);
  });
}

function subjectOptions(books: BrowseBookRow[]) {
  return [...new Set(books.flatMap((book) => book.subjects.map(rollupSubjectName)))]
    .sort((a, b) => a.localeCompare(b))
    .map((subject) => ({ value: subject, label: subject }));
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

function CatalogTopicTag({
  topic,
  isPrimary,
  onClick,
}: {
  topic: string;
  isPrimary?: boolean;
  onClick: React.MouseEventHandler<HTMLAnchorElement>;
}) {
  return (
    <Link
      className={`topic-tag topic-tag-compact focus-ring ${isPrimary ? "topic-tag-primary" : ""}`}
      href={`/books?topic=${encodeURIComponent(topic)}`}
      onClick={onClick}
    >
      {titleCaseLabel(topic)}
    </Link>
  );
}

function titleCaseLabel(value: string) {
  const smallWords = new Set(["a", "an", "and", "as", "at", "but", "by", "for", "from", "in", "nor", "of", "on", "or", "the", "to", "vs", "with"]);
  return value
    .toLowerCase()
    .split(/(\s+|[-/&])/)
    .map((part, index) => {
      if (!/[a-z0-9]/.test(part)) return part;
      if (index > 0 && smallWords.has(part)) return part;
      return part.charAt(0).toUpperCase() + part.slice(1);
    })
    .join("");
}

function DensityIcon({ density }: { density: "compact" | "normal" | "roomy" }) {
  if (density === "compact") return <Rows4 size={16} strokeWidth={1.8} />;
  if (density === "roomy") return <Rows2 size={16} strokeWidth={1.8} />;
  return <Rows3 size={16} strokeWidth={1.8} />;
}
