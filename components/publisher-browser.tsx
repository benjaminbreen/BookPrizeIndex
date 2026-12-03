import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { ImprintLogoMark } from "@/components/imprint-logo-mark";
import type { AwardRegionFilter } from "@/lib/award-region";
import { regionLabel } from "@/lib/award-region";
import { type BookTypeFilter, imprintSlug, imprintsForPublisher, imprintStats, publisherSlug, publisherStats } from "@/lib/catalog";
import { booksById, data } from "@/lib/data";
import { getImprintLogo } from "@/lib/imprint-logos";

type SortKey = "major_activity" | "all_activity" | "name" | "imprints";
type AnalysisView = "publishers" | "imprints";
type TimeWindow = "recent" | "all";

const RECENT_YEARS = 30;

// Phones: label beside control, one filter per row. Tablet: filters wrap side by side. Desktop: label above control.
const FILTER_GROUP = "flex min-w-0 items-center gap-3 max-sm:w-full lg:flex-col lg:items-start lg:gap-2";
const FILTER_LABEL = "filter-label w-[5.5rem] shrink-0 sm:w-auto";

export function PublisherBrowser({
  analysisView = "imprints",
  bookType = "all",
  letter = null,
  region,
  sortKey = "major_activity",
  timeWindow = "recent",
}: {
  analysisView?: AnalysisView;
  bookType?: BookTypeFilter;
  letter?: string | null;
  region: AwardRegionFilter;
  sortKey?: SortKey;
  timeWindow?: TimeWindow;
}) {
  const sinceYear = timeWindow === "recent" ? new Date().getFullYear() - RECENT_YEARS : undefined;
  const queryState = { analysisView, bookType, letter, region, sortKey, timeWindow };
  const allRows = data.publishers
    .map((publisher) => ({
      publisher,
      stats: publisherStats(publisher.id, sinceYear, region, bookType),
      imprints: imprintsForPublisher(publisher.id)
        .map((imprint) => ({ imprint, stats: imprintStats(imprint.id, sinceYear, region, bookType) }))
        .filter((row) => row.stats.books > 0)
        .sort((a, b) => compareImprintRows(a, b, "major_activity")),
    }))
    .filter((row) => row.stats.books > 0);
  const publishersById = new Map(data.publishers.map((publisher) => [publisher.id, publisher]));
  const publisherRows = allRows
    .filter((row) => matchesLetter(row.publisher.name, letter))
    .sort((a, b) => comparePublisherRows(a, b, sortKey));
  const allImprintRows = data.imprints
    .map((imprint) => ({
      imprint,
      publisher: imprint.publisherId ? publishersById.get(imprint.publisherId) : undefined,
      stats: imprintStats(imprint.id, sinceYear, region, bookType),
    }))
    .filter((row) => row.stats.books > 0);
  const imprintRows = allImprintRows
    .filter((row) => matchesLetter(row.imprint.shortName ?? row.imprint.name, letter))
    .sort((a, b) => compareImprintRows(a, b, sortKey));

  const formAppearances = bookType === "all"
    ? data.appearances
    : data.appearances.filter((appearance) => (booksById.get(appearance.bookId)?.bookType ?? "nonfiction") === bookType);
  const totalAppearances = formAppearances.length;
  const years = formAppearances.map((appearance) => appearance.year);
  const topPublishers = [...allRows].sort((a, b) => b.stats.majorAppearances - a.stats.majorAppearances || b.stats.majorScore - a.stats.majorScore || b.stats.score - a.stats.score || a.publisher.name.localeCompare(b.publisher.name)).slice(0, 5);
  const topImprints = [...allImprintRows].sort((a, b) => compareImprintRows(a, b, "major_activity")).slice(0, 5);
  const topPublisherRows = topPublishers
    .map((row) => ({
      label: row.publisher.name,
      value: row.stats.majorAppearances,
      href: `/publishers/${publisherSlug(row.publisher)}`,
    }))
    .filter((row) => row.value > 0);
  const topImprintRows = topImprints
    .map(({ imprint, stats }) => ({
      label: imprint.name,
      value: stats.majorAppearances,
      href: `/imprints/${imprintSlug(imprint)}`,
    }))
    .filter((row) => row.value > 0);

  return (
    <main>
      <section className="border-b hairline bg-[var(--paper)]">
        <div className="mx-auto grid max-w-7xl gap-5 px-4 py-6 sm:px-6 sm:py-8 lg:grid-cols-[1fr_0.8fr] lg:items-end lg:gap-8 lg:py-10 lg:px-8">
          <div>
            <p className="font-[var(--font-mono)] text-xs uppercase tracking-[0.18em] muted">Publishers and imprints</p>
            <h1 className="mt-3 font-[var(--font-serif)] text-4xl font-light leading-tight sm:text-5xl">Browse imprints by publisher.</h1>
            <p className="mt-4 max-w-2xl font-[var(--font-serif)] text-lg font-light leading-7 muted sm:mt-5 sm:text-xl sm:leading-8">
              Publishers are parent organizations. Imprints are publishing labels grouped beneath each publisher and ordered by award activity.
            </p>
            <p className="mt-3 max-w-2xl text-sm leading-6 muted">
              Historical labels and short-lived sub-imprints are consolidated under their clearest parent publisher where the source data supports it.
            </p>
          </div>
          <div className="grid grid-cols-2 border-l hairline sm:grid-cols-4">
            <HeroMetric value={allRows.length} label="Publishers" />
            <HeroMetric value={bookType === "all" ? data.imprints.length : allImprintRows.length} label="Imprints" />
            <HeroMetric value={totalAppearances.toLocaleString()} label="Appearances" />
            <HeroMetric value={`${Math.min(...years)}-${Math.max(...years)}`} label="Year range" />
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-5 sm:px-6 lg:px-8">
        <div className="filter-toolbar mb-4 flex flex-wrap items-center gap-x-6 gap-y-2.5 border-y hairline px-1 py-3 lg:items-end lg:gap-y-4 lg:py-2">
          <div className={FILTER_GROUP}>
            <span className={FILTER_LABEL}>View</span>
            <div className="segmented-control">
              {(["publishers", "imprints"] as const).map((view) => (
                <Link
                  className={`segment-button focus-ring inline-flex items-center justify-center sm:min-w-28 capitalize ${analysisView === view ? "segment-button-active" : ""}`}
                  href={publisherBrowserHref(queryState, {
                    analysisView: view,
                    sortKey: view === "imprints" && sortKey === "imprints" ? "major_activity" : sortKey,
                  })}
                  key={view}
                >
                  {view}
                </Link>
              ))}
            </div>
          </div>

          <div className={FILTER_GROUP}>
            <span className={FILTER_LABEL}>Book type</span>
            <div className="segmented-control">
              {(["all", "fiction", "nonfiction"] as const).map((item) => (
                <Link
                  className={`segment-button focus-ring inline-flex items-center justify-center sm:min-w-20 ${bookType === item ? "segment-button-active" : ""}`}
                  href={publisherBrowserHref(queryState, { bookType: item })}
                  key={item}
                >
                  {bookTypeLabel(item)}
                </Link>
              ))}
            </div>
          </div>

          <div className={FILTER_GROUP}>
            <span className={FILTER_LABEL}>Awards</span>
            <div className="segmented-control">
              {(["all", "us", "international"] as const).map((item) => (
                <Link
                  className={`segment-button focus-ring inline-flex items-center justify-center sm:min-w-24 ${region === item ? "segment-button-active" : ""}`}
                  href={publisherBrowserHref(queryState, { region: item })}
                  key={item}
                >
                  {regionLabel(item)}
                </Link>
              ))}
            </div>
          </div>

          <div className={FILTER_GROUP}>
            <span className={FILTER_LABEL}>Period</span>
            <div className="segmented-control">
              <Link
                className={`segment-button focus-ring inline-flex items-center justify-center ${timeWindow === "recent" ? "segment-button-active" : ""}`}
                href={publisherBrowserHref(queryState, { timeWindow: "recent" })}
              >
                Last {RECENT_YEARS} yrs
              </Link>
              <Link
                className={`segment-button focus-ring inline-flex items-center justify-center ${timeWindow === "all" ? "segment-button-active" : ""}`}
                href={publisherBrowserHref(queryState, { timeWindow: "all" })}
              >
                All time
              </Link>
            </div>
          </div>

          <div className={FILTER_GROUP}>
            <span className={FILTER_LABEL}>Sort</span>
            <div className="flex flex-wrap gap-1.5 lg:flex-nowrap">
              {sortOptions(analysisView).map((option) => (
                <Link
                  className={`filter-chip focus-ring px-3 py-1.5 ${sortKey === option.value ? "segment-button-active" : ""}`}
                  href={publisherBrowserHref(queryState, { sortKey: option.value })}
                  key={option.value}
                >
                  {option.label}
                </Link>
              ))}
            </div>
          </div>

          <Link className="filter-action focus-ring inline-flex items-center justify-center gap-2 px-4 py-2 text-sm max-sm:w-full sm:ml-auto" href="/imprints">
            All imprints
            <ChevronRight size={15} />
          </Link>
        </div>

        <div className="grid gap-5 lg:grid-cols-[1fr_22rem]">
          <div>
          <div className="paper-surface overflow-hidden border hairline">
            {analysisView === "publishers" ? (
              publisherRows.length ? publisherRows.map(({ publisher, stats, imprints }, index) => (
                <div className="paper-surface grid gap-4 border-b hairline p-4 last:border-b-0 lg:grid-cols-[18rem_1fr]" key={publisher.id}>
                  <Link className="group" href={`/publishers/${publisherSlug(publisher)}`}>
                    <p className="font-[var(--font-mono)] text-xs plain-number muted">{String(index + 1).padStart(2, "0")}</p>
                    <h2 className="mt-2 font-[var(--font-serif)] text-2xl font-light group-hover:text-[var(--accent)]">{publisher.name}</h2>
                    <p className="mt-2 font-[var(--font-mono)] text-xs muted">
                      {stats.imprints} imprints / {stats.majorAppearances} major / {stats.appearances} total
                    </p>
                  </Link>
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                    {imprints.slice(0, 6).map(({ imprint, stats: itemStats }) => {
                      return (
                        <Link className="group grid grid-cols-[1fr_auto] items-center gap-3 border hairline px-4 py-3 transition hover:bg-[var(--accent-soft)]" href={`/imprints/${imprintSlug(imprint)}`} key={imprint.id}>
                          <span>
                            <span className="block text-sm font-medium">{imprint.shortName ?? imprint.name}</span>
                            <span className="mt-1 block font-[var(--font-mono)] text-xs muted">{itemStats.majorAppearances} major / {itemStats.appearances} total</span>
                          </span>
                          <ChevronRight size={15} className="transition group-hover:translate-x-0.5" />
                        </Link>
                      );
                    })}
                  </div>
                </div>
              )) : (
                <PublisherEmptyState view="publishers" />
              )
            ) : (
              imprintRows.length ? imprintRows.map(({ imprint, publisher, stats }, index) => (
                <Link
                  className="group paper-surface grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-3 gap-y-3 border-b hairline p-4 transition last:border-b-0 hover:bg-[var(--accent-soft)] sm:grid-cols-[2.5rem_minmax(0,1fr)_10rem] sm:gap-4 xl:grid-cols-[3rem_minmax(0,1.25fr)_12rem_9rem]"
                  href={`/imprints/${imprintSlug(imprint)}`}
                  key={imprint.id}
                >
                  <p className="pt-1 font-[var(--font-mono)] text-xs plain-number muted">{String(index + 1).padStart(2, "0")}</p>
                  <span className="flex min-w-0 items-center gap-3 sm:gap-4">
                    <ImprintLogoMark className="h-12 w-14 sm:h-16 sm:w-20" logoPath={getImprintLogo(imprint.id)?.logoPath} name={imprint.name} />
                    <span className="min-w-0">
                      <span className="block font-[var(--font-serif)] text-xl font-light leading-tight group-hover:text-[var(--accent)] sm:text-2xl">{imprint.shortName ?? imprint.name}</span>
                      <span className="mt-1 block text-sm muted sm:mt-2">
                        {imprint.shortName ? `${imprint.name} / ${publisher?.name ?? "Parent not yet sourced"}` : publisher?.name ?? "Parent not yet sourced"}
                      </span>
                    </span>
                  </span>
                  <span className="hidden text-sm xl:block">
                    <span className="block font-[var(--font-mono)] text-[0.66rem] uppercase tracking-[0.14em] muted">Parent</span>
                    <span className="mt-1 block">{publisher?.name ?? "Not yet sourced"}</span>
                  </span>
                  <span className="col-start-2 flex flex-wrap gap-x-3 gap-y-1 font-[var(--font-mono)] text-xs muted sm:col-start-auto sm:grid sm:content-start sm:gap-1">
                    <span><span className="plain-number text-[var(--ink)]">{stats.books}</span> books</span>
                    <span><span className="plain-number text-[var(--ink)]">{stats.majorAppearances}</span> major<span className="hidden sm:inline"> appearances</span></span>
                    <span><span className="plain-number text-[var(--ink)]">{stats.appearances}</span><span className="sm:hidden"> total</span><span className="hidden sm:inline"> appearances</span></span>
                  </span>
                </Link>
              )) : (
                <PublisherEmptyState view="imprints" />
              )
            )}
          </div>
          </div>

          <aside className="grid content-start gap-4">
          <RankingPanel title="Top publishers by major awards" href="/publishers" rows={topPublisherRows} />
          <RankingPanel title="Top imprints by major awards" href="/imprints" rows={topImprintRows} />
          <div className="paper-surface border hairline p-5">
            <h2 className="font-[var(--font-mono)] text-xs uppercase tracking-[0.18em] muted">Browse by letter</h2>
            <div className="mt-4 grid grid-cols-9 gap-2 font-[var(--font-mono)] text-xs">
              {"ABCDEFGHIJKLMNOPQRSTUVWXYZ#".split("").map((item) => (
                <Link
                  className={`filter-chip focus-ring grid h-8 place-items-center ${letter === item ? "segment-button-active" : ""}`}
                  href={publisherBrowserHref(queryState, { letter: letter === item ? null : item })}
                  key={item}
                >
                  {item}
                </Link>
              ))}
            </div>
          </div>
          </aside>
        </div>
      </section>
    </main>
  );
}

function PublisherEmptyState({ view }: { view: AnalysisView }) {
  return (
    <div className="px-4 py-14 text-center sm:px-6">
      <p className="text-lg">No {view} match the current filters.</p>
      <p className="mt-2 text-sm muted">Try another letter, book type, award region, or period.</p>
      <Link className="filter-action focus-ring mt-5 inline-flex items-center gap-2 px-4 py-3 text-sm" href="/publishers">
        Reset publisher view
      </Link>
    </div>
  );
}

function HeroMetric({ value, label }: { value: string | number; label: string }) {
  return (
    <div className="border-r border-b hairline px-3 py-3 text-center even:border-r-0 sm:border-b-0 sm:px-4 sm:py-4 sm:even:border-r sm:last:border-r-0 lg:py-6">
      <p className="plain-number whitespace-nowrap text-xl lg:text-2xl">{value}</p>
      <p className="mt-1 font-[var(--font-mono)] text-[0.66rem] uppercase tracking-[0.14em] muted lg:mt-2">{label}</p>
    </div>
  );
}

function RankingPanel({ title, rows, href }: { title: string; href: string; rows: { label: string; value: number; href: string }[] }) {
  return (
    <div className="paper-surface border hairline p-5">
      <h2 className="font-[var(--font-mono)] text-xs uppercase tracking-[0.18em] muted">{title}</h2>
      {rows.length ? (
        <div className="mt-4 grid gap-2">
          {rows.map((row, index) => (
            <Link className="grid grid-cols-[auto_1fr_auto] gap-3 text-sm transition hover:text-[var(--accent)]" href={row.href} key={row.href}>
              <span className="plain-number muted">{index + 1}</span>
              <span>{row.label}</span>
              <span className="plain-number">{row.value}</span>
            </Link>
          ))}
        </div>
      ) : (
        <p className="mt-4 text-sm muted">No major-award activity for this view.</p>
      )}
      <Link className="mt-4 inline-flex items-center gap-2 text-sm transition hover:text-[var(--accent)]" href={href}>
        View full list
        <ChevronRight size={15} />
      </Link>
    </div>
  );
}

type QueryState = {
  analysisView: AnalysisView;
  bookType: BookTypeFilter;
  letter: string | null;
  region: AwardRegionFilter;
  sortKey: SortKey;
  timeWindow: TimeWindow;
};

function bookTypeLabel(bookType: BookTypeFilter) {
  if (bookType === "fiction") return "Fiction";
  if (bookType === "nonfiction") return "Nonfiction";
  return "All";
}

function publisherBrowserHref(
  current: QueryState,
  updates: Partial<QueryState>,
) {
  const next = { ...current, ...updates };
  const params = new URLSearchParams();
  if (next.analysisView !== "imprints") params.set("view", next.analysisView);
  if (next.bookType !== "all") params.set("type", next.bookType);
  if (next.region !== "all") params.set("awards", next.region);
  if (next.timeWindow !== "recent") params.set("period", next.timeWindow);
  if (next.sortKey !== "major_activity") params.set("sort", next.sortKey);
  if (next.letter) params.set("letter", next.letter);
  const query = params.toString();
  return query ? `/publishers?${query}` : "/publishers";
}

function sortOptions(analysisView: AnalysisView): Array<{ value: SortKey; label: string }> {
  return [
    { value: "major_activity", label: "Major awards" },
    { value: "all_activity", label: "All awards" },
    { value: "name", label: analysisView === "publishers" ? "Publisher A-Z" : "Imprint A-Z" },
    ...(analysisView === "publishers" ? [{ value: "imprints" as const, label: "Most imprints" }] : []),
  ];
}

function matchesLetter(name: string, letter: string | null) {
  if (!letter) return true;
  const first = name[0]?.toUpperCase() ?? "#";
  return letter === "#" ? !/[A-Z]/.test(first) : first === letter;
}

function comparePublisherRows(
  a: { publisher: { name: string }; stats: ReturnType<typeof publisherStats> },
  b: { publisher: { name: string }; stats: ReturnType<typeof publisherStats> },
  sortKey: SortKey,
) {
  if (sortKey === "name") return a.publisher.name.localeCompare(b.publisher.name);
  if (sortKey === "imprints") return b.stats.imprints - a.stats.imprints || a.publisher.name.localeCompare(b.publisher.name);
  if (sortKey === "all_activity") return b.stats.score - a.stats.score || b.stats.majorScore - a.stats.majorScore || a.publisher.name.localeCompare(b.publisher.name);
  return b.stats.majorAppearances - a.stats.majorAppearances || b.stats.majorScore - a.stats.majorScore || b.stats.score - a.stats.score || a.publisher.name.localeCompare(b.publisher.name);
}

function compareImprintRows(
  a: { imprint: { name: string; shortName?: string }; stats: ReturnType<typeof imprintStats> },
  b: { imprint: { name: string; shortName?: string }; stats: ReturnType<typeof imprintStats> },
  sortKey: SortKey,
) {
  const aName = a.imprint.shortName ?? a.imprint.name;
  const bName = b.imprint.shortName ?? b.imprint.name;
  if (sortKey === "name") return aName.localeCompare(bName);
  if (sortKey === "all_activity") return b.stats.score - a.stats.score || b.stats.majorScore - a.stats.majorScore || aName.localeCompare(bName);
  return b.stats.majorAppearances - a.stats.majorAppearances || b.stats.majorScore - a.stats.majorScore || b.stats.score - a.stats.score || aName.localeCompare(bName);
}
