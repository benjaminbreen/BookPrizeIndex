# The Book Prize Index Roadmap

## Product Goal

The Book Prize Index is a free public resource for writers, researchers, librarians, publishers, and curious readers. V1 established a source-backed nonfiction prize corpus across US, UK/Ireland, Canadian, and international awards, complete with metadata enrichment, provenance UI, hybrid keyword + semantic search, public CC-BY-4.0 releases, and saved/shared reading lists.

The next major milestone is **expanding the index to include fiction books and many more prizes** while keeping the corpus verifiable, fast to iterate on, and within platform storage/runtime limits.

## Guiding Principles

- **Award records are canonical:** A raw row is `award + category + year + status + title + author + source`, and books are deduped from those rows.
- **Every public appearance has a source URL:** Prefer official archives; mark secondary sources and coverage caveats explicitly rather than hiding gaps.
- **LLMs are parsers and classifiers, not factual sources:** Every prize row must trace back to a cited source URL or manual file.
- **Separate durable inputs from generated artifacts:** Hand-curated data lives in `sources/` and raw records in `data/raw/`; generated enrichment, public bundles, and QA summaries are reproducible build products.

---

## Completed Foundation (V1 Nonfiction)

Run `npm run status` for live counts. Core V1 systems now shipped in production:

- **Normalized nonfiction prize corpus:** 86 award programs / 191 categories across US, UK, Canada, and international nonfiction prizes (including non-English prizes with `originalLanguage` and `englishEdition` gating).
- **Book identity & metadata enrichment:** Deterministic book deduping, alias/distinct-pair tables, ISBN discovery, Open Library + Google Books summaries, locally cached book covers, imprint normalization, Wikipedia evidence, NYT Bestseller stats, Library of Congress shelf placements, and author discovery.
- **Discovery & search:** Dense catalog browse (`/books`), hybrid keyword + two-vector semantic **Meaning** search (`/api/search/semantic`) with query expansion and rate/concurrency guards, subjects/topics taxonomies, publisher/imprint/award detail pages, and interactive exploratory views (`/experiments`, `/fun/*`).
- **Provenance, sharing & open data:** Detail-page source attribution, `/about` and `/methodology`, local IndexedDB saved lists + Vercel Blob shared lists, and CC-BY-4.0 downloads + `/api/v1/*` endpoints.

---

## Next Phase: Harness Hardening, Fiction Expansion & Scale

### Stage 1: Agent Harness & Verification (In Progress)
- Unified `npm test`, `npm run status`, `npm run verify:fast`, and `npm run verify` commands.
- Full CI verification in `.github/workflows/data-quality.yml` (`lint`, all unit tests, `prizes.json` referential validation, `data:build`, `report:quality`).
- Concise `AGENTS.md` + modular playbooks in `docs/` (`architecture.md`, `importing-prizes.md`, `enrichment-pipeline.md`) and complete `.env.example`.

### Stage 2: First-Class `bookType` Schema & Identity Guardrails
- Add explicit `bookType` (`"nonfiction" | "fiction" | "poetry" | "drama" | "young_people" | "mixed"`) across `PrizeCategoryRegistryEntry`, `RawAwardRecord`, `Award`, `Book`, `BrowseBookRow`, and `BookCatalogQuery` / `semanticRowMatchesFilters` (replacing fragile substring inference in `scripts/build/browse-data.ts`).
- Harden `scripts/build/title-resolver.ts` so prefix matching only collapses explicit subtitles with compatible year/type (preventing false merges of fiction sequels/series), and add `sources/book-redirects.json` for stable URL redirects when titles expand.
- Generalize nonfiction-only assumptions:
  - `isTrustedWikipediaBookEvidence()` in `scripts/build/curation.ts` (accept novels, novellas, short-story collections).
  - Medium-aware subject fallback (not `"General Nonfiction"` for every book) and a fiction genre/form taxonomy paired with cross-cutting `/topics`.
  - Book-type-aware AI profiles, reader traits, semantic query-expansion prompts, NYT bestseller lists (`hardcover-fiction`), and `/fun/*` + `/experiments` filtering.

### Stage 3: Onboarding Ergonomics, Storage & UI Scaling
- Standardize prize onboarding with a single importer runner/scaffold and retire legacy `.xlsx` / ad-hoc script splits.
- Split `scripts/build-data.ts` (2,920 lines) into modular build steps and move inline override maps & public award descriptions into `sources/` JSON files (separating public copy from internal scraper/QA notes).
- Address Git & Vercel bundle growth before doubling/tripling the corpus: remove experiment dumps from `data/reports/`, replace unbounded `detailCache` with a bounded cache, and plan off-Git or sharded storage for covers, `.f32` vectors, and per-book detail payloads.
- Upgrade `/books` `Award` and `Publisher` filters from native `<select>` dropdowns to searchable comboboxes, surface `Book Type` across `/`, `/books`, `/awards/[program]`, `/subjects`, `/publishers`, and `/experiments`, and fix desktop/mobile table overflow and naming consistency (`Meaning` vs `Semantic`).

### Stage 4: Fiction Pilot & Broad Rollout
- Pilot end-to-end with three flagship fiction awards spanning single-category and multi-category programs:
  1. Booker Prize
  2. Pulitzer Prize for Fiction (alongside existing Pulitzer nonfiction categories)
  3. National Book Award for Fiction (alongside existing NBA nonfiction categories)
- Validate multi-category program pages, fiction genres/profiles, recognition scoring parity across fiction vs. nonfiction, and semantic search quality before scaling to broader international, speculative, mystery, translated, and literary fiction prizes.
