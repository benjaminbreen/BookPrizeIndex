# Book Metadata, Taxonomy & Semantic Search Pipeline

Use this workflow after award records are imported and built (`npm run data:build`). Each enrichment pass writes to its own generated file under `sources/enrichment/` so passes do not overwrite one another or manual overrides in `sources/curation.json`.

Run `npm run status` before and after major passes to measure real coverage gains.

## 1. Prioritized Queue & Focused Passes

Inspect missing metadata before running API-backed passes:

```bash
npm run books:queue -- --limit 100
npm run books:queue -- --lane high_value --limit 100
```

Supported lanes: `high_value`, `identity_needed`, `cover_needed`, `summary_needed`, `catalog_completion`, `imprint_only`, `low_confidence_review`.

Attempt ledgers in `data/cache/*-attempts.json` skip previously failed or low-confidence rows when their missing-field state has not changed. Pass `--retry-failures` only when deliberately retesting.

## 2. Core Bibliographic Enrichment (Preferred Order)

### ISBN Discovery (`sources/enrichment/isbn.generated.json`)
Run ISBN discovery **before** broad summary or metadata passes so downstream lookups can match by ISBN-13 instead of heuristic title/author search:

```bash
npm run isbn:discover -- --lane high_value --limit 200 --request-delay-ms 250 --concurrency 3 --checkpoint-every 50
npm run data:build
```

- Prefers the earliest plausible English trade edition with ISBN-13 (not award year, which can lag publication).
- Filters out ebooks, audiobooks, large-print, translations, excerpts, and school/library bindings; leaves ambiguous ties in `data/reports/isbn-review-queue.json`.

### Summaries (`sources/enrichment/summaries.generated.json`)
Dedicated text-completion pass writing conservative catalog fields (`summary`, `subjectCategories`, `pageCount`, `publicationYear`, `isbn13`, `links.publisher`, `sourceIds`):

```bash
npm run summaries:enrich -- --limit 500 --provider open_library --request-delay-ms 250 --concurrency 3 --checkpoint-every 50
GOOGLE_BOOKS_API_KEY=... npm run summaries:enrich -- --limit 500 --provider google_books --isbn-only --request-delay-ms 500 --concurrency 1 --checkpoint-every 50
```

- Providers: `open_library`, `google_books`, `all`, `open_library_dump` (requires `--open-library-editions-dump` / `--open-library-works-dump` on a spacious disk; compressed dumps are ~15 GB combined).
- Unauthenticated Google Books requests may fail with `429 RESOURCE_EXHAUSTED`; set `GOOGLE_BOOKS_API_KEY` in `.env.local`.
- Inspect `data/reports/summary-enrichment-report.json` after each batch; if most rows are `no_new_fields` or `not_found`, switch provider strategy instead of raising `--limit`.

### Agent-sourced summaries (`sources/enrichment/summaries.sourced.generated.json`)
For books the catalog APIs cannot describe, an AI agent searches the web for a page about the book (Wikipedia, publisher, prize page, review), checks title, author and year, and writes a 50–110 word summary from that page only, citing it. Instructions: `scripts/prompts/sourced-summary-agent.md`.

- Give each agent a batch of about ten books as JSON (id, title, authors, years, prizes, ISBN). Review the results by hand: drop rows whose source does not describe the book, and remove praise, reception or prize claims.
- Keep the reviewed results in `sources/sourced-summaries/`, then run `npx tsx scripts/import-sourced-summaries.ts sources/sourced-summaries/*.json`. Only `found` rows that pass the checks (length, no quotations, cited URL, match evidence) are imported. This file loads after `summaries.generated.json`, so it fills gaps and replaces short blurbs.
- The web fetch tool gives the agent a digest of the page rather than the raw text, so a summary can only be as accurate as that digest.
- Then rerun `classify-fiction.ts` and `subjects:classify` with `--book-ids` for the new books.

### General Book Metadata (`sources/enrichment/books.generated.json`)
Targeted Open Library / Google Books metadata completion (`npm run books:enrich` or `npm run data:enrich`):

```bash
npm run books:enrich -- --lane identity_needed --fields isbn13,publicationYear,publisherId,publisherLink --limit 50
npm run books:enrich -- --lane cover_needed --fields thumbnailUrl --limit 50
```

- Merges into `sources/enrichment/books.generated.json` and writes `data/reports/book-enrichment-report.json`.
- Do not run concurrently while another agent is curating book metadata.

### Publication years and wrong-edition matches
Open Library work records often carry the year of another volume, a translation or a misdated edition, and title matching can land on an earlier book by the same author (Caro's earlier Johnson volumes, Frank's earlier Dostoevsky volumes). The rules live in `scripts/build/publication-year.ts`:

- `books:enrich` and `summaries:enrich` reject any candidate dated more than five years before the book's first prize appearance, and take none of its fields (year, ISBN, summary, publisher, cover link). They also never set a year more than three years after it.
- `report:quality` counts any uncurated year more than five years before the first prize appearance as a hard issue.
- Genuine early years (translation prizes, revised editions, retrospective awards) are confirmed with a source-backed `publicationYear` in `sources/curation.json`. Fix the ISBN, cover and summary from the same wrong match there too.

### Covers (`sources/enrichment/covers.generated.json`, `public/book-covers/`)
```bash
npm run covers:discover
npm run covers:cache
```
Caches acceptable remote cover thumbnails locally under `public/book-covers/` and records outcomes in `data/reports/cover-cache-report.json`.

To fill covers for a known set of books (for example a new prize wave), restrict the online lookups and the cache step with `--book-ids`:
```bash
npm run covers:discover -- --book-ids id1,id2 --openlibrary-isbn --google-isbn --openlibrary-title --google-title
npm run covers:cache -- --book-ids id1,id2
```

## 3. Publishers & Imprints

Catalog APIs return raw publisher strings that mix imprints, parent conglomerates, and edition noise. Imprint normalization is deliberately separate from generic book enrichment:

- Curated mappings live in `sources/imprint-normalization.json` (`raw -> { imprint, publisher, confidence }`).
- Generated output lives in `sources/enrichment/imprints.normalized.json` (never hand-edit).
- Broad-parent policy: For Penguin Random House, Macmillan, Hachette, HarperCollins, Simon & Schuster, Wiley, or Springer, prefer the first US/UK trade imprint when catalog evidence establishes it—do not flatten broad parent publishers into same-name imprints. (Exception: Wiley technical/reference records may use `Wiley` as both imprint and publisher when no specific imprint like Wiley-Blackwell or Jossey-Bass applies.)

Commands:
```bash
npm run data:imprints              # rebuild -> normalize imprints -> rebuild
npm run data:imprints:resolve      # investigate broad-parent rows -> imprints.resolved.generated.json
npm run report:publishers          # publisher/imprint QA audit
npm run imprints:enrich-editions -- --book-type fiction --dry-run   # exact-ISBN edition lookups; restrict with --book-type or --book-ids, check counts with --dry-run
```

Precedence in `normalize-imprints.ts`: a mapped publisher string from the raw award record beats exact-ISBN edition evidence and imprints set by earlier automated passes, because the award record names the edition that was recognized (edition evidence often describes a reprint or another country's edition). A parent-only award string such as "Macmillan" fills a gap but does not replace a specific imprint. When records from several prizes disagree, the most frequently named imprint wins, then the earliest record. Unmapped evidence goes to the review queue and does not remove an existing imprint. `sources/curation.json` overrides all of this.
Inspect `data/reports/imprint-review-queue.json` and `data/reports/imprint-resolution-report.json`, add reusable mappings to `sources/imprint-normalization.json`, and put one-off book fixes in `sources/curation.json`.

## 4. Deferred & Specialized Enrichment Passes

Keep these separate from core Open Library / Google Books runs:

- **Wikipedia (`npm run data:wikipedia`):** Conservative book-page evidence in `sources/enrichment/wikipedia.generated.json` + `data/reports/wikipedia-enrichment-report.json`. Filtered at build time by `isTrustedWikipediaBookEvidence()` in `scripts/build/curation.ts`.
- **NYT Bestsellers (`npm run data:bestsellers`):** Requires `NYT_BOOKS_API_KEY`; writes `data/public/nyt-bestsellers.json` and `sources/enrichment/nyt-bestsellers.generated.json`.
- **Library of Congress Shelf (`npm run data:library-shelf`):** Extracts LCC call numbers into `sources/enrichment/library-classifications.generated.json`.
- **Authors (`npm run authors:enrich`, `npm run authors:substack`):** Builds public author discovery profiles in `sources/enrichment/people.generated.json`.

## 5. Subjects, Topics, Reader Traits & LLM Profiles

All classifier outputs are **evidence, not ground truth**. Always inspect review reports and put authoritative overrides in `sources/curation.json`.

- **Subjects** (`sources/subjects.json`, `sources/subject-map.json`): Primary browse taxonomy; build-time evidence scoring picks one `primarySubject`. Refresh raw catalog labels with `npm run data:subjects` and LLM classifications with `npm run data:subjects:classify` (requires `OPENAI_API_KEY`, honors `--dry-run` and `--budget-usd`).
- **Topics** (`sources/topics.json`): Granular book-level tags. Run `npm run data:topics`; generated rows can be rejected via `reviewStatus: "rejected"`.
- **Reader traits** (`sources/reader-traits.json`): Deterministic UX signals (`npm run data:reader-traits`).
- **Semantic profiles & renown** (`npm run semantic-profiles:pilot`, `npm run renown:promote`): LLM-extracted profiles and renown signals. Respect model pricing in `lib/llm-models.ts` and budget ceilings before running. For new books, run `npx tsx scripts/enrich-semantic-profiles-pilot.ts --book-ids id1,id2 --run-label <label> --max-spend-usd <usd>`: it profiles only those nonfiction books with summaries and merges them into `semantic-profiles.generated.json` instead of replacing the file. A very small `--max-spend-usd` prints the projected cost and stops before any call.
- `topics:classify -- --dry-run` estimates spend without making embedding or LLM calls. `classify-fiction.ts` and `subjects:classify` take `--book-ids`.
- `reader-traits:classify` recomputes every nonfiction book. After catalog-wide changes such as scoring, many existing rows shift slightly; review the diff before committing it with a targeted enrichment run.

## 6. Semantic Search Index & Evaluation

```bash
npm run semantic:index -- --dry-run    # Check token & USD estimate first
npm run data:semantic                  # Rebuild catalog -> embeddings -> galaxy projection
npm run semantic:evaluate              # Evaluate against data/semantic-evaluation-queries.json
```

- Embeddings use `text-embedding-3-small` (`512` dimensions, separate content & experience vectors, incremental hash reuse).
- Defer full semantic index rebuilds until catalog text/summaries/taxonomy change materially (e.g., +500 summaries or a new prize wave).
- Keep ranking generic and corpus-driven—never hard-code boosts for specific demo queries, titles, or eras.

## 7. QA & Compaction

```bash
npm run report:duplicates    # Writes data/reports/book-duplicate-review.json
npm run report:quality       # Duplicate review + hard catalog defect checks (exits non-zero on hard issues)
npm run reports:compact      # Keeps compact summaries in data/reports/, full rows in data/reports/ci-artifacts/
```
