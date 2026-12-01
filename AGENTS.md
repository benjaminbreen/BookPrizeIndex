# Agent Notes

The Book Prize Index is a static-first Next.js app for exploring major book prize records—built first for nonfiction and now preparing to expand into fiction and broader international prize coverage. It is a free public resource for writers, researchers, publishers, librarians, and readers.

## Quick Start & Verification

Do **not** rely on hardcoded corpus counts in documentation; check live metrics directly:

```bash
npm run status              # Live corpus counts, metadata coverage, quality & semantic index status
npm run size:check          # Large-file audit, plus per-function sizes after `npx next build` (Vercel limit: 250 MB per function)
npm run verify:fast         # Typecheck + all unit tests + raw corpus & prizes.json validation (no file writes)
npm run verify              # verify:fast + full data:build + report:quality
npm run award:import -- <prize-id>   # Run any prize importer by ID (or `-- --list`)
npm run award:new -- --help          # Scaffold a new prize registry entry, importer, and fixture test
npm run dev                 # Next.js dev server
```

Key individual commands:

- `npm run lint`: TypeScript check (`tsc --noEmit`). Next 16 does not support `next lint`.
- `npm test`: Run all unit tests across `lib/`, `scripts/`, and `scripts/import-award-records/`.
- `npm run data:validate:raw`: Validate raw award records and `sources/prizes.json`, updating `data/raw/award-records/import-report.json` (pass `-- --check` to validate without writing).
- `npm run data:build`: Rebuild `data/public/`, `data/cache/catalog.full.generated.json`, and compact `data/reports/`.
- `npm run data:release`: Build `public/data/latest/` CSV/JSON/manifest release artifacts.
- `npm run report:quality`: Run duplicate detection and catalog hard-issue checks.
- `npm run models:compare`: Compare query-interpretation models on the semantic search evaluation set (defaults to `BASELINE_REASONING_MODEL` vs. `DEFAULT_REASONING_MODEL` in `lib/llm-models.ts`; pass `-- --models a,b` to try others). Run before changing any model default.
- `npm run build`: Full production build (`data:build` -> `data:release` -> `report:quality` -> `reports:compact` -> `next build`).

## Repository Map

- **Durable sources of truth (hand-curated or deterministic raw imports):**
  - `sources/`: Prize registry (`prizes.json`), curation (`curation.json`), book alias/distinct tables, taxonomy definitions (`subjects.json`, `subject-map.json`, `topics.json`, `reader-traits.json`), imprint mappings (`imprint-normalization.json`), award submissions, and seed inputs.
  - `data/raw/award-records/`: Source-backed normalized award appearances (one JSON file per prize/importers).
- **Generated enrichment patches (owned by specific scripts — do not hand-edit):**
  - `sources/enrichment/*.json`: Separate per-pass patches (`books`, `summaries`, `isbn`, `covers`, `imprints.normalized`, `wikipedia`, `subjects`, `topics`, `reader-traits`, `semantic-profiles`, `renown`, `nyt-bestsellers`, `library-classifications`, `people`).
- **Generated app artifacts (rebuilt by `data:build`, `semantic:index`, `fun:build`, `data:release`):**
  - `data/public/`: `catalog-books.json`, `catalog-entities.json`, `browse.json`, `book-semantic-index.{json,f32,experience.f32}`, `library-shelf.json`, `nyt-bestsellers.json`.
  - `public/data/latest/`, `public/book-covers/`, `public/book-details/`, `public/fun/`: Static downloadable releases, cached cover thumbnails, per-book detail payloads (served by the CDN, never bundled into server functions), and visualization datasets.
  - `data/reports/`: Compact committed QA summaries (full row-level QA output goes to gitignored `data/reports/ci-artifacts/`).
  - `data/cache/`: Gitignored provider caches, attempt ledgers, and `catalog.full.generated.json` (see `data/cache/README.md`).
- **Application & pipeline code:**
  - `app/`, `components/`, `lib/`: Next.js App Router pages, UI components, data loaders, search/ranking logic, and tests.
  - `scripts/`: Build pipeline (`build-data.ts`, `scripts/build/`), award importers (`scripts/import-award-records/`), enrichment/classification scripts, and QA reporters.

## Non-Negotiable Rules

1. **Sources over guesses:** Every public award appearance must carry a `sourceUrl` (or be explicitly marked manual/draft). Never use LLM output as a factual source for award records; LLMs may only parse cited source text or classify/profile existing catalog text.
2. **Never hand-edit generated files:** Put manual fixes in `sources/curation.json`, `sources/imprint-normalization.json`, `sources/book-aliases.json`, or `sources/book-distinct-pairs.json`, then rebuild.
3. **Keep parallel workflows separate:** Award-history importing (`data/raw/award-records/` + `sources/prizes.json`) and book metadata enrichment (`sources/enrichment/`) are separate workflows. Coordinate prize ownership before importing, and do not run broad enrichment while another agent is curating metadata.
4. **Preserve provenance & honesty:** Encode coverage gaps, source confidence, and uncertainty explicitly in `sources/prizes.json` and QA reports rather than hiding them.
5. **Respect LLM model & budget guards:** Centralize model IDs and list prices in `lib/llm-models.ts`. Always check `--dry-run` / `--budget-usd` before large OpenAI/Gemini runs, and do not hard-code query-specific hacks into semantic search ranking.
6. **Follow the editorial design system:** Read `DESIGN.md` before UI work. Keep the Swiss-minimalist visual language, reuse existing design primitives and CSS variables in `app/globals.css` (no arbitrary hex colors), and never reintroduce a full-catalog import into book drawers or detail request paths.
7. **Fix defects at the right layer:** If enrichment uncovers a duplicate book, bad title/author/year, or wrong edition, fix it in the raw importer, `sources/book-aliases.json`, or `sources/curation.json` rather than silently overwriting generated patches.

## Detailed Playbooks

Read the relevant doc before starting work in that area:

- [docs/architecture.md](docs/architecture.md) — Data flow, runtime artifacts, caching, semantic search architecture, and verification gates.
- [docs/importing-prizes.md](docs/importing-prizes.md) — Adding or refreshing prizes, `sources/prizes.json` conventions, importer standards, and raw QA.
- [docs/enrichment-pipeline.md](docs/enrichment-pipeline.md) — ISBN discovery, summaries, covers, imprints, Wikipedia, NYT bestsellers, subjects/topics, reader traits, and semantic index rebuilds.
- [docs/affiliate-links.md](docs/affiliate-links.md) — Retailer/affiliate link behavior and disclosure requirements.
- [DESIGN.md](DESIGN.md) — Visual principles, reference pages (`/subjects`, `/books`, `/subjects/[slug]`), controls, and mobile rules.
- [PLAN.md](PLAN.md) — Product roadmap, completed milestones, and expansion plan (including fiction & scale).
