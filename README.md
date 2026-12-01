# The Book Prize Index

The Book Prize Index is a free, static-first searchable index of major book prizes and award-recognized books—built first for nonfiction and history, with expansion to fiction and additional international prizes planned next. It gathers publicly available, source-linked data about literary awards, winners, finalists, shortlists, longlists, publishers, imprints, subjects, topics, and bibliographic metadata.

The project was created by Benjamin Breen, a history professor at the University of California, Santa Cruz.

## Purpose

Book prize histories are scattered across award websites, publisher pages, press releases, archives, and reference works. The Book Prize Index brings those records into a verifiable public catalog for readers, writers, scholars, librarians, publishers, editors, and booksellers.

## Data & Releases

- Records are built from deterministic importers in `scripts/import-award-records/` backed by official award archives and reputable secondary sources, preserving source URLs and confidence ratings.
- Machine-readable CC-BY-4.0 dataset releases (`JSON`, `CSV`, and manifest) are published at `/data` (`public/data/latest/`) and exposed via `/api/v1/*`.
- Run `npm run status` for live corpus counts, metadata coverage, and quality metrics.

## Technology

- Next.js (App Router), TypeScript, Tailwind CSS
- Static JSON/binary catalog artifacts compiled from `sources/` and `data/raw/award-records/`
- Hybrid keyword and embedding-backed **Meaning** search (`/api/search/semantic`)
- Local IndexedDB saved books & reading lists with optional Vercel Blob sharing (`/lists/<id>`, `/reading-lists/<id>`)

Designed for deployment on Vercel as a static-first web application.

## Development & Verification

Copy `.env.example` to `.env.local` and configure any optional provider keys you need (`OPENAI_API_KEY` for Meaning search and semantic indexing; `GOOGLE_BOOKS_API_KEY` / `NYT_BOOKS_API_KEY` for enrichment scripts).

```bash
npm ci
npm run status        # Live corpus & coverage snapshot
npm run verify:fast   # Typecheck + all unit tests + raw corpus validation
npm run verify        # verify:fast + full catalog build + quality report
npm run dev           # Start Next.js dev server
```

See [AGENTS.md](AGENTS.md), [DESIGN.md](DESIGN.md), [PLAN.md](PLAN.md), and the playbooks in `docs/` (`architecture.md`, `importing-prizes.md`, `enrichment-pipeline.md`, `affiliate-links.md`) for pipeline and design conventions.

### Semantic search safeguards

Meaning search requires `OPENAI_API_KEY` on the server. The public endpoint keeps no visitor identifiers or query history and applies a process-wide cost guard before provider calls: 20 requests per minute and 3 concurrent searches by default. Operators can tune `SEMANTIC_SEARCH_REQUESTS_PER_MINUTE` and `SEMANTIC_SEARCH_MAX_CONCURRENT`, or set `SEMANTIC_SEARCH_ENABLED=false` as an immediate kill switch. Provider-level project budgets remain the final backstop when a serverless host runs more than one process.

### Saved books and lists

Individual books and user-created reading lists are kept locally in the browser's IndexedDB storage, alongside completed Meaning searches that users choose to freeze. Personal lists can be prepared for sharing with a creator display name, edited title, optional introduction, selected books, and chosen order. Sharing writes an immutable, content-addressed JSON snapshot to Vercel Blob (`/reading-lists/<id>` for personal lists; `/lists/<id>` for frozen semantic lists) with generated social-preview images and Markdown export.

Connect a Vercel Blob store to production so `BLOB_STORE_ID` (OIDC) or `BLOB_READ_WRITE_TOKEN` (legacy) is available; set `BLOB_ACCESS=private` for private stores. Locally, when neither credential is configured, snapshots use the gitignored `.semantic-lists/` and `.personal-lists/` directories. Shared pages are unlisted and excluded from search-engine indexing, and opening a saved or shared list never invokes the semantic-search provider.
