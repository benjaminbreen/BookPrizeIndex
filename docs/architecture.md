# Architecture & Data Flow

## End-to-End Pipeline

The Book Prize Index is a static-first Next.js App Router application. All catalog data is compiled ahead of time from durable source files into compact runtime JSON/binary artifacts:

```text
sources/prizes.json + data/raw/award-records/*.json + sources/manifest.json
  -> scripts/build-data.ts
     - dedupes award rows into books (title-resolver + sources/book-aliases.json)
     - merges sources/enrichment/*.json (generated) then sources/curation.json (manual overrides)
     - resolves subjects, topics, stats, related books, award programs, and submissions
     - validates taxonomy and writes QA summaries
  -> outputs:
     - data/cache/catalog.full.generated.json      (gitignored; used by enrichment & QA scripts)
     - data/public/catalog-books.json              (compact shared book index + stats)
     - data/public/catalog-entities.json           (programs, awards, editions, appearances, publishers, imprints, subjects)
     - public/book-details/<bookId>.json           (per-book drawer payload + provenance sources; static files served by the CDN)
     - data/public/browse.json                     (precomputed rows for /, /books, /awards, /subjects)
     - data/public/library-shelf.json              (Library of Congress shelf view)
     - data/reports/*.json                         (compact committed QA summaries)
     - data/reports/ci-artifacts/*.json            (gitignored full row-level QA dumps)
```

Secondary build stages read from `data/cache/catalog.full.generated.json` or `data/public/`:

- `npm run data:release` (`scripts/build-public-release.ts`): Writes CC-BY-4.0 downloadable release files (`book-prize-index.json`, `book-prize-index.csv`, `manifest.json`) to `public/data/latest/`.
- `npm run semantic:index` (`scripts/build-semantic-index.ts`): Builds `data/public/book-semantic-index.json` plus Float32 binary vector files (`book-semantic-index.f32` and `book-semantic-index.experience.f32`).
- `npm run fun:build`: Rebuilds visual/exploratory datasets in `public/fun/` (`cover-spectrum`, `nonfiction-galaxy`, `llm-choice`, `nonfiction-talks`, previews).

## Core Library Modules (`lib/`)

- `lib/types.ts`: Public catalog types (`Book`, `Award`, `AwardProgram`, `AwardAppearance`, `Publisher`, `Imprint`, `SubjectDecision`, `BookReaderProfile`, `BookRenownProfile`, `ExperimentalSemanticProfile`, `PublicData`).
- `lib/award-records.ts`: Raw award record and `sources/prizes.json` registry types.
- `lib/data.ts`: Loads `catalog-books.json` and `catalog-entities.json` and builds lookup maps (`booksById`, `booksBySlug`, `awardsById`, `appearancesByBookId`, etc.).
- `lib/book-detail-artifacts.ts`: Reads `public/book-details/<bookId>.json` for server-rendered book pages: from disk in dev and during the build, and from the CDN in production functions, which `next.config.ts` keeps free of these files. The drawer fetches the same static files directly (`lib/book-detail-url.ts`). Never import the full catalog into drawer request paths.
- `lib/browse-data.ts` & `lib/browse-types.ts`: Typed access to `data/public/browse.json`.
- `lib/book-type.ts`: First-class `BookType` (`"nonfiction" | "fiction" | "poetry" | "drama" | "young_people" | "mixed"`) and `BookTypeFilter` helpers. Absent `bookType` defaults safely to `"nonfiction"` for V1 backward compatibility.
- `lib/book-catalog-query.ts`: Shared filtering (`bookType`, `language`, `region`, `subject`, `topic`, `awardIds`, `publisherId`, `metadata`), sorting, and pagination used by `/books` and `/api/books/search`. Must stay aligned with `semanticRowMatchesFilters` in `lib/semantic-search.ts` (asserted in `lib/semantic-index-storage.test.ts`).
- `lib/semantic-search.ts` & `lib/semantic-index-storage.ts`: Embedding text builders, binary `.f32` vector loader, hybrid ranking, and query-intent helpers.
- `lib/semantic-search-guard.ts`: Process-wide rate/concurrency guard and kill switch (`SEMANTIC_SEARCH_ENABLED`).
- `lib/llm-models.ts`: Canonical registry of LLM model IDs, display names, and per-million-token pricing used for budget guards.
- `lib/public-release.ts`: Public CC-BY-4.0 release shaping consumed by `public/data/latest/` and `/api/v1/*`.

## Runtime & Deployment Notes

- **Hosting:** Designed for Vercel.
- **ISR & CDN caching (`next.config.ts`):**
  - Top 250 book pages are prerendered at build time (`app/books/[slug]/page.tsx`); remaining slugs render dynamically with `revalidate = 86400`.
  - Crawler-heavy query-string routes (`/books`, `/publishers`, `/fun/library-of-congress-shelf`) emit `Vercel-CDN-Cache-Control: s-maxage=86400, stale-while-revalidate=604800`.
  - Book slug renames are tracked in `sources/book-redirects.json` and loaded into permanent redirects by `next.config.ts` so existing URLs and shared lists do not 404.
- **Semantic search (`/api/search/semantic`):** Requires `OPENAI_API_KEY` on the server (and optionally `GEMINI_API_KEY` for alternate query expansion). Returns `503` if the key or semantic index is missing.
- **Saved & shared reading lists:** Local saves live in browser IndexedDB (`lib/saved-semantic-lists.ts`, `lib/personal-list.ts`). Shared snapshots (`/lists/<id>`, `/reading-lists/<id>`) write content-addressed JSON to Vercel Blob in production, or `.semantic-lists/` and `.personal-lists/` locally.

## Verification & CI Gates

- `npm run status`: Prints live corpus counts, metadata coverage, quality status, and semantic index status.
- `npm run verify:fast`: Runs `npm run lint` (`tsc --noEmit`), `npm test` (all `*.test.ts`), and `npm run data:validate:raw:check` (raw record + `sources/prizes.json` validation without mutating `import-report.json`).
- `npm run verify`: Runs `verify:fast` followed by `npm run data:build` and `npm run report:quality`.
- `npm run size:check`: Lists the largest committed and generated files, and, when a production build exists in `.next/server`, the size of every server function from its Next.js trace file. Vercel rejects any single function over 250 MB uncompressed; the check warns at 200 MB and fails at 240 MB. `npm run build` and CI run it with `--require-build` after `next build`. A function's size includes every file it reads from disk (book-detail files are excluded from every trace for this reason; see `lib/book-detail-artifacts.ts`) and every JSON file it imports, so moving or slimming those files is what keeps functions under the limit.
- `npm run payload:check`: Checks rendered HTML payload budgets against a running local server (`http://localhost:3000` by default, or `--base-url=...`).
- `.github/workflows/data-quality.yml`: Runs `verify` (`lint`, `test`, `data:validate:raw:check`) followed by `reports` (`data:build`, `report:quality`, `reports:compact`, `next build`, `size:check -- --require-build`, uploading `data/reports/ci-artifacts/`).
