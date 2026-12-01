import Link from "next/link";
import { languageName } from "@/lib/book-language";
import type { Metadata } from "next";
import type React from "react";
import { notFound } from "next/navigation";
import { ArrowUpRight } from "lucide-react";
import { BookRetailerLinks } from "@/components/book-retailer-links";
import { ExpandableBookDescription } from "@/components/expandable-book-description";
import { LibraryLookupLink } from "@/components/library-lookup-link";
import { ReportCorrectionLink } from "@/components/report-correction-link";
import { SaveBookControl } from "@/components/save-book-control";
import { BookDetailKeyboardNav } from "@/components/book-detail-keyboard-nav";
import { ShelfNeighborhood } from "@/components/shelf-neighborhood";
import { authorPlatformLinksFor } from "@/lib/author-platform-links";
import { readBookDetailArtifact } from "@/lib/book-detail-artifacts";
import {
  appearancesByBookId,
  awardsById,
  booksByAuthorName,
  booksById,
  booksBySlug,
  data,
  getBookStats,
  imprintsById,
  publishersById,
  statusLabels,
} from "@/lib/data";
import { rollupSubjectName, rollupSubjectSlug } from "@/lib/subject-rollup";
import { compactDescription } from "@/lib/site";
import { libraryShelfNeighborhoodFor } from "@/lib/library-shelf-data";
import { savedBookInputFromBook } from "@/lib/saved-library-types";
import type { AwardAppearance, Book, ExperimentalSemanticEntity, ExperimentalSemanticProfile, WikipediaBookEvidence } from "@/lib/types";
import type { BookAuthorPlatformLink } from "@/lib/book-drawer-types";

const STATIC_BOOK_PAGE_LIMIT = 250;

export const dynamicParams = true;
// Only the top pages are prerendered; caching the rest keeps sitemap crawls from
// re-rendering thousands of cold routes.
export const revalidate = 86400;

export function generateStaticParams() {
  return [...data.books]
    .sort((a, b) => {
      const aStats = getBookStats(a.id);
      const bStats = getBookStats(b.id);
      return (
        bStats.score - aStats.score ||
        bStats.majorWins - aStats.majorWins ||
        bStats.wins - aStats.wins ||
        (b.publicationYear ?? 0) - (a.publicationYear ?? 0) ||
        a.title.localeCompare(b.title)
      );
    })
    .slice(0, STATIC_BOOK_PAGE_LIMIT)
    .map((book) => ({ slug: book.slug }));
}

type PageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const book = booksBySlug.get(slug);
  if (!book) return { title: "Book / The Book Prize Index", robots: { index: false, follow: false } };
  const authors = book.authors.map((author) => author.name).join(", ");
  const title = `${book.title}${authors ? ` by ${authors}` : ""} / The Book Prize Index`;
  const description = bookMetadataDescription(book);
  const images = book.thumbnailUrl ? [{ url: book.thumbnailUrl, alt: `Cover of ${book.title}` }] : undefined;
  return {
    title,
    description,
    alternates: { canonical: `/books/${book.slug}` },
    openGraph: {
      title,
      description,
      url: `/books/${book.slug}`,
      images,
    },
    twitter: {
      card: images ? "summary_large_image" : "summary",
      title,
      description,
      images,
    },
  };
}

export default async function BookPage({ params }: PageProps) {
  const { slug } = await params;
  const compactBook = booksBySlug.get(slug);
  if (!compactBook) notFound();
  const detail = await readBookDetailArtifact(compactBook.id);
  const book = detail?.book ?? compactBook;
  const stats = getBookStats(book.id);
  const appearances = [...(appearancesByBookId.get(book.id) ?? [])].sort(compareAwardAppearances);
  const winsCount = appearances.filter((appearance) => isWinningStatus(appearance.status)).length;
  const imprint = book.imprintId ? imprintsById.get(book.imprintId) : undefined;
  const publisher = book.publisherId ? publishersById.get(book.publisherId) : undefined;
  const wikipediaEvidence = detail?.wikipediaEvidence;
  const authorPlatforms = authorPlatformLinksFor(book.authors);
  const detailSourcesById = new Map((detail?.sources ?? []).map((source) => [source.id, source]));
  const firstAwardYear = appearances.length ? Math.min(...appearances.map((appearance) => appearance.year)) : undefined;
  const latestRecognition = appearances.length ? Math.max(...appearances.map((appearance) => appearance.year)) : undefined;
  const authorNames = new Set(book.authors.map((author) => author.name));
  const booksByAuthor = [...authorNames]
    .flatMap((authorName) => booksByAuthorName.get(authorName) ?? [])
    .filter((candidate, index, candidates) => candidate.id !== book.id && candidates.findIndex((item) => item.id === candidate.id) === index)
    .slice(0, 1);
  const relatedBooks = (book.relatedBookIds ?? [])
    .map((bookId) => booksById.get(bookId))
    .filter((candidate): candidate is Book => Boolean(candidate))
    .slice(0, 4);
  const detailDescription = detailPageDescription(book);
  const wikipediaInfobox = wikipediaEvidence?.infobox;
  const shelfNeighborhood = libraryShelfNeighborhoodFor(book.id);
  const shelfPrevious = shelfNeighborhood?.before.at(-1);
  const shelfNext = shelfNeighborhood?.after[0];

  return (
    <main className="book-detail-page">
      <section className="mx-auto grid max-w-7xl gap-6 px-4 py-6 sm:px-6 lg:grid-cols-[16rem_minmax(0,1fr)_20rem] lg:items-start lg:px-8">
        <aside className="border-r-0 hairline lg:border-r lg:pr-6">
          <BookCover title={book.title} author={book.authors.map((author) => author.name).join(", ")} thumbnailUrl={book.thumbnailUrl} />
          <div className="mt-3 max-w-[14.5rem]">
            <SaveBookControl book={savedBookInputFromBook(book)} />
          </div>
          <dl className="mt-3 grid text-[0.72rem]">
            <RailMeta label="Author" value={<AuthorRailValue authors={book.authors} platforms={authorPlatforms} />} />
            <RailMeta
              label="Publisher"
              value={publisher
                ? <Link className="book-detail-text-link" href={`/publishers/${publisher.id.replace(/^publisher-/, "")}`}>{publisher.name}</Link>
                : metadataValue(undefined, wikipediaInfobox?.publisher, "Not yet sourced")}
            />
            <RailMeta
              label="Imprint"
              value={imprint ? <Link className="book-detail-text-link" href={`/imprints/${imprint.id.replace(/^imprint-/, "")}`}>{imprint.name}</Link> : "Unknown"}
            />
            <RailMeta label="Publication year" value={metadataValue(book.publicationYear ? String(book.publicationYear) : undefined, wikipediaInfobox?.publicationDate, "Unknown")} />
            <RailMeta label="Pages" value={metadataValue(book.pageCount ? String(book.pageCount) : undefined, wikipediaInfobox?.pages, "Not yet sourced")} />
            <RailMeta label="ISBN" value={metadataValue(book.isbn13.join(", ") || undefined, wikipediaInfobox?.isbn, "Not yet sourced")} />
            {book.originalLanguage && book.originalLanguage !== "en" ? (
              <RailMeta
                label="Original language"
                value={languageName(book.originalLanguage)}
              />
            ) : null}
            {book.translators?.length ? (
              <RailMeta label="Translated by" value={book.translators.join(", ")} />
            ) : null}
            {book.englishEdition?.title ? (
              <RailMeta
                label="English edition"
                value={
                  <span>
                    {book.englishEdition.title}
                    {book.englishEdition.publisher || book.englishEdition.year ? (
                      <span className="muted">
                        {" "}
                        ({[book.englishEdition.publisher, book.englishEdition.year].filter(Boolean).join(", ")})
                      </span>
                    ) : null}
                    {book.englishEdition.isbn13 ? (
                      <span className="muted block">ISBN {book.englishEdition.isbn13}</span>
                    ) : null}
                  </span>
                }
              />
            ) : book.originalLanguage && book.originalLanguage !== "en" ? (
              <RailMeta label="English edition" value="None found" />
            ) : null}
          </dl>
        </aside>

        <section className="min-w-0">
          <h1 className="font-[var(--font-serif)] text-4xl font-light leading-[1.06] sm:text-5xl">{book.title}</h1>
          {book.subtitle ? <p className="mt-2 text-xl">{book.subtitle}</p> : null}
          <p className="mt-3 flex flex-wrap gap-x-2 text-lg muted">
            {book.authors.map((author) => (
              <Link className="book-detail-text-link" href={`/authors/${author.id.replace(/^person-/, "")}`} key={author.id}>
                {author.name}
              </Link>
            ))}
          </p>

          <div className="mt-6 max-w-3xl space-y-4 text-base leading-7">
            {detailDescription ? (
              <ExpandableBookDescription text={detailDescription} />
            ) : (
              <>
                <p className="muted">{recognitionSentence(appearances)}</p>
                <p className="muted">
                  No summary has been sourced for this record yet.
                  {pendingFieldLabels(book).length
                    ? ` Also still unsourced: ${listSentence(pendingFieldLabels(book))}.`
                    : ""}
                </p>
              </>
            )}
          </div>

          {wikipediaEvidence ? <WikipediaReferencePanel evidence={wikipediaEvidence} /> : null}

          <div className="mt-6 flex flex-wrap gap-2.5">
            {book.primarySubject ? (
              <SubjectEvidenceHint book={book}>
                <SubjectPill index={0} subject={book.primarySubject} />
              </SubjectEvidenceHint>
            ) : null}
            {book.topics.map((topic, index) => <TopicTag isPrimary={topic === book.primaryTopic || index === 0} key={topic} topic={topic} />)}
          </div>
        </section>

        <aside className="book-detail-stats mt-6 text-sm lg:mt-14">
          <dl>
            <StatLine label="Awards won" value={String(stats.wins)} />
            <StatLine label="Shortlisted" value={String(stats.statuses.finalist + stats.statuses.shortlist)} />
            <StatLine label="Longlisted" value={String(stats.statuses.longlist)} />
            <StatLine label="First award year" value={String(firstAwardYear ?? "Unknown")} />
            <StatLine label="Latest recognition" value={String(latestRecognition ?? "Unknown")} />
            <StatLine label="Award score" value={String(stats.score)} />
          </dl>
          {book.nytBestseller ? <NytBestsellerPanel stats={book.nytBestseller} /> : null}
          <LibraryLookupLink book={book} />
          <BookRetailerLinks book={book} />
        </aside>
      </section>

      <section className="border-t hairline">
        <div className="mx-auto grid max-w-7xl gap-0 px-4 sm:px-6 lg:grid-cols-[1fr_24rem] lg:px-8">
          <div className="py-8 lg:pr-10">
            <div className="flex items-center justify-between gap-4">
              <h2 className="font-[var(--font-serif)] text-2xl font-light">Award History</h2>
              <p className="font-[var(--font-mono)] text-xs muted">
                <span className="plain-number">{winsCount}</span> wins · <span className="plain-number">{appearances.length}</span> total
              </p>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[720px] border-collapse text-left">
                <thead className="font-[var(--font-mono)] text-[0.68rem] uppercase tracking-[0.12em] muted">
                  <tr className="border-b hairline">
                    <th className="py-2 pr-4 font-normal">Award</th>
                    <th className="px-4 py-2 font-normal">Year</th>
                    <th className="px-4 py-2 font-normal">Result</th>
                    <th className="px-4 py-2 font-normal">Category / Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {appearances.map((appearance) => {
                    const award = awardsById.get(appearance.awardId);
                    const isMajor = award?.awardType === "major_award";
                    const isWinner = isWinningStatus(appearance.status);
                    return (
                      <tr className={`award-history-row border-b hairline text-sm ${isWinner ? "award-history-winner" : ""} ${isMajor ? "award-history-major" : ""}`} key={appearance.id}>
                        <td className="py-2 pl-3 pr-4">
                          {award ? (
                            <Link className="book-award-row-link transition hover:text-[var(--accent)]" href={`/awards/${award.slug}`}>
                              <span>{award.name}</span>
                              {isMajor ? <span className="award-major-pill">Major</span> : null}
                            </Link>
                          ) : null}
                        </td>
                        <td className="plain-number px-4 py-2 text-xs muted">{appearance.year}</td>
                        <td className={`px-4 py-2 ${isWinner ? "award-status-winner" : "award-status-secondary"}`}>{statusLabels[appearance.status]}</td>
                        <td className="px-4 py-2 muted">
                          {appearance.sourceUrl ? (
                            <a className="inline-flex items-center gap-1 hover:text-[var(--ink)]" href={appearance.sourceUrl}>
                              {sourceLabelForAppearance(appearance, detailSourcesById)} <ArrowUpRight size={12} />
                            </a>
                          ) : (
                            "Source URL pending"
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Link
              className="focus-ring mt-5 inline-flex items-center gap-2 border hairline px-4 py-3 font-[var(--font-mono)] text-xs uppercase tracking-[0.12em] transition hover:bg-[var(--accent-soft)]"
              href="/awards"
            >
              View all award history ({appearances.length})
              <ArrowUpRight size={13} />
            </Link>
          </div>

          <aside className="border-t hairline py-8 lg:border-l lg:border-t-0 lg:pl-10">
            <h2 className="font-[var(--font-serif)] text-2xl font-light">Browse connections</h2>
            <div className="mt-5 border-t hairline">
              {booksByAuthor.map((candidate) => (
                <ConnectionRow book={candidate} href={`/books/${candidate.slug}`} key={candidate.id} label={`Books by ${book.authors[0]?.name}`} meta="same author" />
              ))}
            </div>
            {relatedBooks.length ? (
              <div className="mt-8">
                <h3 className="font-[var(--font-mono)] text-xs uppercase tracking-[0.18em] muted">Related books</h3>
                <div className="mt-3 border-t hairline">
                  {relatedBooks.map((candidate) => (
                    <ConnectionRow
                      book={candidate}
                      href={`/books/${candidate.slug}`}
                      key={candidate.id}
                      label={candidate.title}
                      meta={`${getBookStats(candidate.id).lists} records`}
                    />
                  ))}
                </div>
              </div>
            ) : null}
          </aside>
        </div>
      </section>

      {shelfNeighborhood ? (
        <section className="border-t hairline">
          <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
            <ShelfNeighborhood neighborhood={shelfNeighborhood} />
          </div>
        </section>
      ) : null}

      {book.experimentalSemanticProfile ? (
        <ExperimentalSemanticProfilePanel profile={book.experimentalSemanticProfile} />
      ) : null}

      <section className="book-detail-footer border-t hairline">
        <div className="mx-auto flex max-w-7xl flex-col items-center gap-4 px-4 py-8 sm:px-6 lg:px-8">
          <BookDetailKeyboardNav
            shelfNextHref={shelfNext ? `/books/${shelfNext.slug}` : undefined}
            shelfPreviousHref={shelfPrevious ? `/books/${shelfPrevious.slug}` : undefined}
            slug={book.slug}
          />
          <ReportCorrectionLink
            path={`/books/${book.slug}`}
            recordId={book.id}
            recordTitle={book.title}
            recordType="book"
          />
        </div>
      </section>
    </main>
  );
}

function ExperimentalSemanticProfilePanel({ profile }: { profile: ExperimentalSemanticProfile }) {
  const flagged = profile.reviewStatus === "flagged";
  const figures = mergeExperimentalEntities(profile.centralFigures, profile.lowerConfidenceCandidates?.centralFigures);
  const places = mergeExperimentalEntities(profile.centralPlaces, profile.lowerConfidenceCandidates?.centralPlaces);
  const argument = profile.argument.present
    ? { statement: profile.argument.statement, confidence: profile.argument.confidence }
    : profile.lowerConfidenceCandidates?.argument ?? null;
  return (
    <section className="experimental-profile-section border-t hairline">
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <details className="experimental-profile" open>
          <summary className="experimental-profile-summary focus-ring">
            <span className="min-w-0">
              <span className="experimental-profile-kicker">Experimental book profile</span>
              <span className="experimental-profile-disclosure">Generated by GPT-5.6 Luna · may contain inaccuracies</span>
            </span>
            <span aria-hidden="true" className="experimental-profile-toggle">
              <span className="experimental-profile-toggle-open">View generated fields</span>
              <span className="experimental-profile-toggle-close">Close</span>
              <span className="experimental-profile-toggle-mark">+</span>
            </span>
          </summary>

          <div className="experimental-profile-body">
            <p className="experimental-profile-note">
              An unverified reading of the catalog description—every field is shown with the model&apos;s own confidence, and lower numbers are more likely to be wrong.
              {flagged ? " Automated checks have flagged this profile for extra review." : ""}
            </p>

            <ol className="experimental-profile-grid">
              <li className="experimental-profile-field">
                <p className="experimental-profile-field-label"><span>01</span> Central figures</p>
                <ExperimentalEntityList entities={figures} />
              </li>

              <li className="experimental-profile-field">
                <p className="experimental-profile-field-label"><span>02</span> Central places</p>
                <ExperimentalEntityList entities={places} />
              </li>

              <li className="experimental-profile-field">
                <p className="experimental-profile-field-label"><span>03</span> Suggested argument</p>
                {argument ? (
                  <div className={`experimental-profile-argument ${argument.confidence < ARGUMENT_CONFIDENCE_FLOOR ? "is-low" : ""}`}>
                    <p>{argument.statement}</p>
                    <p className="plain-number experimental-profile-confidence">{confidencePercent(argument.confidence)} confidence</p>
                  </div>
                ) : (
                  <p className="experimental-profile-empty">Not extracted.</p>
                )}
              </li>

              <li className="experimental-profile-field">
                <p className="experimental-profile-field-label"><span>04</span> Reading orientation</p>
                <div className="experimental-profile-orientation">
                  <p>
                    <span className="plain-number experimental-profile-score">{Math.round(profile.academicOrientation.score)}</span>
                    <span className="muted"> / 100 academic</span>
                  </p>
                  <p className="experimental-profile-orientation-label">{academicOrientationLabel(profile.academicOrientation.score)}</p>
                  <p className="experimental-profile-empty">Intended readership and scholarly apparatus—not quality or importance.</p>
                </div>
              </li>
            </ol>

            <p className="experimental-profile-method">
              Percentages are the model&apos;s own estimates · profile confidence <span className="plain-number">{confidencePercent(profile.profileConfidence)}</span>
            </p>
          </div>
        </details>
      </div>
    </section>
  );
}

const ENTITY_CONFIDENCE_FLOOR = 0.7;
const ARGUMENT_CONFIDENCE_FLOOR = 0.6;

function mergeExperimentalEntities(accepted: ExperimentalSemanticEntity[], lower?: ExperimentalSemanticEntity[]) {
  const byName = new Map<string, ExperimentalSemanticEntity>();
  for (const entity of [...accepted, ...(lower ?? [])]) {
    const existing = byName.get(entity.name);
    if (!existing || entity.confidence > existing.confidence) byName.set(entity.name, entity);
  }
  return [...byName.values()].sort((a, b) => b.confidence - a.confidence);
}

function ExperimentalEntityList({ entities }: { entities: ExperimentalSemanticEntity[] }) {
  if (!entities.length) return <p className="experimental-profile-empty">Not extracted.</p>;
  return (
    <ul className="experimental-profile-entity-list">
      {entities.map((entity) => (
        <li className={entity.confidence < ENTITY_CONFIDENCE_FLOOR ? "is-low" : ""} key={entity.name}>
          <span>{entity.name}</span>
          <span className="plain-number experimental-profile-chip">{confidencePercent(entity.confidence)}</span>
        </li>
      ))}
    </ul>
  );
}

function confidencePercent(confidence: number) {
  return `${Math.round(confidence * 100)}%`;
}

function academicOrientationLabel(score: number) {
  if (score <= 20) return "Popular trade";
  if (score <= 40) return "Serious trade";
  if (score <= 60) return "Trade / academic crossover";
  if (score <= 80) return "Academic";
  return "Specialist / reference";
}

function sourceLabelForAppearance(appearance: AwardAppearance, sourcesById: Map<string, { confidence: string }>) {
  const confidences = appearance.sourceIds
    .map((sourceId) => sourcesById.get(sourceId)?.confidence)
    .filter(Boolean);

  if (confidences.includes("official")) return "Official source";
  if (confidences.includes("secondary")) return "Secondary source";
  if (confidences.includes("catalog")) return "Catalog source";
  if (confidences.includes("manual")) return "Curated source";
  return "Source record";
}

function SubjectEvidenceHint({ book, children }: { book: Book; children: React.ReactNode }) {
  const decision = book.subjectEvidence;
  if (!decision) return <>{children}</>;
  const topCandidates = decision.candidates.slice(0, 3);
  const topEvidence = decision.evidence.slice(0, 3);
  return (
    <span className="subject-evidence-hint">
      {children}
      <span className="subject-evidence-tooltip" role="tooltip">
        <span className="subject-evidence-tooltip-title">{decision.primarySubject} · {decision.confidence} confidence</span>
        {decision.confidence === "low" ? (
          <span className="subject-evidence-tooltip-list">
            Catalog subject evidence is still thin for this record; the current assignment is provisional.
          </span>
        ) : null}
        <span className="subject-evidence-tooltip-grid">
          {topCandidates.map((candidate) => (
            <span className="subject-evidence-tooltip-row" key={candidate.subject}>
              <span>{candidate.subject}</span>
              <span className="plain-number">{candidate.score}</span>
              <span>{candidate.evidenceCount} signals</span>
            </span>
          ))}
        </span>
        <span className="subject-evidence-tooltip-list">
          {topEvidence.map((item) => (
            <span key={item.id}>{`${sourceLabel(item.source)}: ${item.rawLabel} -> ${item.mappedSubject}`}</span>
          ))}
        </span>
      </span>
    </span>
  );
}

function sourceLabel(source: NonNullable<Book["subjectEvidence"]>["evidence"][number]["source"]) {
  return source
    .split("_")
    .map((part) => part.slice(0, 1).toUpperCase() + part.slice(1))
    .join(" ");
}

function WikipediaReferencePanel({ evidence }: { evidence: WikipediaBookEvidence }) {
  const excerpt = wikipediaExcerpt(evidence);
  return (
    <aside className="wikipedia-reference mt-5 max-w-3xl">
      <div className="flex items-center justify-between gap-4">
        <p className="font-[var(--font-mono)] text-[0.64rem] uppercase tracking-[0.18em] muted">Wikipedia</p>
        <a className="focus-ring inline-flex items-center gap-1.5 font-[var(--font-mono)] text-[0.64rem] uppercase tracking-[0.12em] muted transition hover:text-[var(--accent)]" href={evidence.url} rel="noreferrer" target="_blank">
          Article
          <ArrowUpRight size={11} />
        </a>
      </div>
      {excerpt ? <p className="wikipedia-reference-text mt-2">{excerpt}</p> : null}
      <p className="mt-2 text-[0.68rem] leading-4 muted">
        From <a className="book-detail-text-link" href={evidence.attribution.url} rel="noreferrer" target="_blank">{evidence.attribution.label}</a>
        {" "}under <a className="book-detail-text-link" href={evidence.attribution.licenseUrl} rel="noreferrer" target="_blank">{evidence.attribution.license}</a>.
      </p>
    </aside>
  );
}

function wikipediaExcerpt(evidence: WikipediaBookEvidence) {
  if (!evidence.extract) return undefined;
  const words = evidence.extract.replace(/\s+/g, " ").trim().split(/\s+/);
  return words.slice(0, 86).join(" ") + (words.length > 86 ? "..." : "");
}

function compareAwardAppearances(a: AwardAppearance, b: AwardAppearance) {
  const awardA = awardsById.get(a.awardId);
  const awardB = awardsById.get(b.awardId);
  const winnerDelta = Number(isWinningStatus(b.status)) - Number(isWinningStatus(a.status));
  if (winnerDelta) return winnerDelta;
  const majorDelta = Number(awardB?.awardType === "major_award") - Number(awardA?.awardType === "major_award");
  if (majorDelta) return majorDelta;
  return b.year - a.year || a.statusRank - b.statusRank || (awardA?.name ?? "").localeCompare(awardB?.name ?? "");
}

function isWinningStatus(status: AwardAppearance["status"]) {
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

// The old copy named the same five fields on every incomplete record, so pages
// that already had a cover and publisher still claimed both were missing.
function pendingFieldLabels(book: Book) {
  return [
    book.publisherId ? "" : "publisher",
    (book.isbn13 ?? []).length ? "" : "ISBN",
    book.thumbnailUrl ? "" : "cover",
    book.pageCount ? "" : "page count",
    book.publicationYear ? "" : "publication year",
  ].filter(Boolean);
}

function listSentence(items: string[]) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

function recognitionSentence(appearances: AwardAppearance[]) {
  // Parenthesised status avoids having to bend every statusLabel into a verb
  // phrase ("was a finalist" but "was shortlisted").
  const named = appearances
    .map((appearance) => {
      const award = awardsById.get(appearance.awardId);
      if (!award) return "";
      return `the ${award.name} (${statusLabels[appearance.status].toLowerCase()}, ${appearance.year})`;
    })
    .filter(Boolean)
    .slice(0, 3);
  if (!named.length) return "This record has no matched prize appearances yet.";
  return `Recognized by ${listSentence(named)}.`;
}

function detailPageDescription(book: Book) {
  const source = book.summary ?? book.displaySummary;
  if (!source) return undefined;
  return source.replace(/\s+/g, " ").trim();
}

function bookMetadataDescription(book: Book) {
  const authors = book.authors.map((author) => author.name).join(", ");
  const identity = `${book.title}${authors ? ` by ${authors}` : ""}${book.publicationYear ? ` (${book.publicationYear})` : ""}`;
  const summary = detailPageDescription(book);
  if (summary) return compactDescription(`${identity}. ${summary}`);
  const awardNames = [...new Set((appearancesByBookId.get(book.id) ?? [])
    .map((appearance) => awardsById.get(appearance.awardId)?.name)
    .filter((name): name is string => Boolean(name)))]
    .slice(0, 3);
  const recognition = awardNames.length ? ` Recognition includes ${awardNames.join(", ")}.` : "";
  return compactDescription(`${identity}.${recognition} Explore its prize history, subjects, publisher metadata, sources, and related nonfiction.`);
}

function BookCover({ title, author, thumbnailUrl }: { title: string; author: string; thumbnailUrl?: string }) {
  if (thumbnailUrl) {
    return <img className="book-detail-cover aspect-[0.72] w-full max-w-[14.5rem] border hairline object-cover" src={thumbnailUrl} alt={`Cover of ${title}`} />;
  }
  return (
    <div className="book-detail-cover aspect-[0.72] w-full max-w-[14.5rem] border hairline bg-[color-mix(in_srgb,var(--panel)_84%,var(--line))] p-6">
      <div className="flex h-full flex-col items-center justify-between border hairline p-5 text-center">
        <p className="font-[var(--font-mono)] text-[0.68rem] uppercase tracking-[0.28em]">{title.slice(0, 52)}</p>
        <div className="h-20 w-20 rounded-full border hairline" />
        <p className="font-[var(--font-mono)] text-[0.68rem] uppercase tracking-[0.2em] muted">{author.slice(0, 42)}</p>
      </div>
    </div>
  );
}

function RailMeta({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[5.7rem_1fr] gap-3 border-b hairline py-1.5">
      <dt className="font-[var(--font-mono)] text-[0.66rem] uppercase tracking-[0.12em] muted">{label}</dt>
      <dd className="plain-number text-right">{value}</dd>
    </div>
  );
}

function AuthorRailValue({ authors, platforms }: { authors: Book["authors"]; platforms: BookAuthorPlatformLink[] }) {
  return (
    <span className="flex flex-col items-end gap-1">
      <span className="flex flex-wrap justify-end gap-x-1.5">
        {authors.map((author) => (
          <Link className="book-detail-text-link" href={`/authors/${author.id.replace(/^person-/, "")}`} key={author.id}>
            {author.name}
          </Link>
        ))}
      </span>
      {platforms.map((platform) => (
        <a
          className="book-detail-text-link inline-flex items-center gap-1 text-[0.68rem]"
          href={platform.url}
          key={`${platform.personId}-${platform.url}`}
          rel="noreferrer"
          target="_blank"
          title={platform.title ?? `${platform.authorName} on Substack`}
        >
          {platform.title ? `${platform.title} · Substack` : "Substack"}
          <ArrowUpRight size={10} />
        </a>
      ))}
    </span>
  );
}

function StatLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[1fr_auto] gap-5 border-b hairline py-2.5">
      <dt className="font-[var(--font-mono)] text-[0.68rem] uppercase tracking-[0.16em] muted">{label}</dt>
      <dd className="text-right">{value}</dd>
    </div>
  );
}

function NytBestsellerPanel({ stats }: { stats: NonNullable<Book["nytBestseller"]> }) {
  const listLabel = stats.lists.map((list) => list.displayName).join(" · ");
  return (
    <div className="mt-5 border-t hairline pt-4">
      <p className="font-[var(--font-mono)] text-[0.68rem] uppercase tracking-[0.16em]">New York Times bestseller</p>
      <p className="mt-1 text-xs muted">{listLabel}</p>
      <dl className="mt-2">
        <StatLine label="Best rank" value={`#${stats.bestRank}`} />
        <StatLine label="Weeks listed" value={String(stats.weeksOnList)} />
        <StatLine label="First listed" value={formatBestsellerDate(stats.firstPublishedDate)} />
        <StatLine label="Latest listing" value={formatBestsellerDate(stats.latestPublishedDate)} />
      </dl>
      <a
        className="mt-3 inline-flex items-center gap-1 font-[var(--font-mono)] text-[0.62rem] uppercase tracking-[0.12em] muted transition hover:text-[var(--ink)]"
        href="https://developer.nytimes.com/docs/books-product/1/overview"
        rel="noreferrer"
        target="_blank"
      >
        New York Times Books API <ArrowUpRight size={11} />
      </a>
    </div>
  );
}

function formatBestsellerDate(value: string) {
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(date)
    : value;
}

function ConnectionRow({ book, href, label, meta }: { book?: Book; href: string; label: string; meta: string }) {
  return (
    <Link className="group flex items-center justify-between gap-4 border-b hairline py-3 text-sm transition hover:bg-[var(--panel)]" href={href}>
      <span className="flex min-w-0 items-center gap-3">
        {book ? <BookThumb book={book} /> : null}
        <span className="min-w-0">{label}</span>
      </span>
      <span className="flex items-center gap-2 font-[var(--font-mono)] text-xs muted">
        {meta}
        <ArrowUpRight size={12} className="transition group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </span>
    </Link>
  );
}

function BookThumb({ book }: { book: Book }) {
  return (
    <span className="book-connection-thumb" aria-hidden="true">
      {book.thumbnailUrl ? <img alt="" src={book.thumbnailUrl} /> : <span>{book.title.trim()[0]?.toUpperCase() ?? "?"}</span>}
    </span>
  );
}

function SubjectPill({ subject, index }: { subject: string; index: number }) {
  const slug = rollupSubjectSlug(subject);
  return (
    <Link className={`subject-chip ${subjectChipClass(subject)} focus-ring rounded-full border hairline px-4 py-2 text-sm`} href={`/subjects/${slug}`}>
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
