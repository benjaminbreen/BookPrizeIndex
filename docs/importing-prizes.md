# Importing Award Records

Use this workflow when adding a new prize or refreshing winners, finalists, shortlists, longlists, ties, categories, and source URLs for an existing prize. Keep award-history importing separate from book metadata enrichment (`docs/enrichment-pipeline.md`).

## Core Rules

1. **Award records are canonical:** A raw row represents `award + category + year + status + title + author + source`. Books are deduped from those rows during `npm run data:build`.
2. **Every row needs a verifiable `sourceUrl`:** Prefer official award archives; use deterministic secondary sources (e.g., Wikipedia MediaWiki wikitables) when official sites block fetches or lack full archives, and record `sourceConfidence: "secondary"` plus the official URL in `sources/prizes.json`.
3. **Never use an LLM as a factual source:** LLMs may help parse cited source text into structured rows during development, but every emitted row must come from a cited URL and pass deterministic validation.
4. **Coordinate prize ownership:** Do not import or rewrite a prize another agent is actively updating.

## Step-by-Step: Adding or Updating a Prize

### Quick Scaffold (Recommended for New Prizes)

Generate the `sources/prizes.json` entry, guarded TypeScript importer, and offline fixture test in one step:

```bash
npm run award:new -- \
  --id booker-prize \
  --name "Booker Prize" \
  --org "Booker Prize Foundation" \
  --geography "United Kingdom / International" \
  --book-type fiction \
  --category-id booker-prize-fiction \
  --category-name "Fiction" \
  --source-url "https://en.wikipedia.org/wiki/Booker_Prize" \
  --official-url "https://thebookerprizes.com/" \
  --award-type major_award \
  --scope general
```

Run any existing or newly scaffolded importer through the unified CLI:

```bash
npm run award:import -- --list
npm run award:import -- <prize-id>
```

### 1. Register the prize in `sources/prizes.json`

Add or update the `PrizeRegistryEntry` (typed in `lib/award-records.ts`):

- `id`, `name`, `organization`, `geography`: Required.
- `awardType`: Default to `"award"`. Use `"major_award"` only for prizes that meet the major-prize criteria below. The registry is the only place major status is decided; a category-level `awardType` overrides the prize-level one.
- `bookType`: `"nonfiction"`, `"fiction"`, `"poetry"`, `"drama"`, `"young_people"`, or `"mixed"` (set at prize level and/or per category; omitted defaults to `"nonfiction"`). Always set `bookType` explicitly for fiction, poetry, drama, young-people's, or multi-form awards.
- `scope`: `"general"` (cross-genre), `"subject"` (single subject area like history or science), or `"discipline"` (professional/trade recognition).
- `foundedYear`, `discontinuedYear`, `dormantYears`: Real-world prize timeline metadata (independent of corpus coverage).
- `officialUrl`: Canonical award website.
- `categories`: Enumerate every category ID emitted by the importer (`id`, `name`, `sourceUrl`, `sourceLabel`, `sourceConfidence`, `importStrategy`, `activeYears`, `coverageNotes`).
  - Only set `allowDynamicCategories: true` when an importer intentionally emits historical or discipline subcategories dynamically (currently `national-book-awards` and `prose-awards`). For all other prizes, `data:validate:raw` rejects unregistered `categoryId`s.

#### Major-prize criteria

A major prize's win scores 10 points against 4 for other prizes, so the choice moves rankings. Mark a prize (or category) `major_award` only when it meets all four tests:

1. **Reach:** open to books from a whole country, a language, or internationally. Not regional, members-only, or limited to academic presses.
2. **Breadth:** covers fiction, general nonfiction, or a broad field such as history, biography or science where it is the leading prize, or is the leading prize of a genre (Hugo, Nebula, Edgar Best Novel, Arthur C. Clarke). Prizes for one discipline or topic, such as Lincoln, Jewish or military history, are not major.
3. **Standing:** has run for at least 10 years, or is a new category or direct successor of a major prize (Women's Prize for Non-Fiction, Nero Book Awards).
4. **Main categories only:** not restricted to debuts or young authors (for example, Costa First Novel stays ordinary).

Decisions outside the criteria, recorded so they can be revisited:

- **Andrew Carnegie Medals and Kirkus Prize are not major** (December 2026). Both meet the tests, but they began in 2012 and 2014, when U.S. nonfiction already had many major prizes. Counting them as major let recent books outrank older ones mainly because more prizes were available to win.
- Prizes under 10 years old that fail the standing test (Deutscher Sachbuchpreis, Kamaladevi Chattopadhyay NIF Book Prize, Premio Strega Saggistica) should be reviewed for promotion once they reach 10 years.

### 2. Write a deterministic importer in `scripts/import-award-records/`

Follow the modern importer pattern (see `scripts/import-award-records/womens-prize-nonfiction.ts`):

- Write normalized `RawAwardRecord[]` to `data/raw/award-records/<prize-id>.json` using `writeRawAwardRecords()` from `scripts/import-award-records/helpers.ts`.
- Reuse shared utilities from `helpers.ts` (`fetchMediaWikiWikitext`, `fetchHtml`, `wikiToPlainText`, `normalizeAuthorList`, `cleanText`, `slugify`, `readPrizeRegistry`) and `wikitable.ts`.
- **Guard `main()`** so parser functions can be imported cleanly in unit tests:
  ```ts
  if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
    main().catch((error) => {
      console.error(error);
      process.exit(1);
    });
  }
  ```
- **Historical regression protection:** `writeRawAwardRecords()` refuses to drop established historical rows from prior years unless you explicitly inspect the diff and pass `--allow-historical-rewrite`.
- **Non-English works:** Set `originalLanguage` (ISO 639-1, omitted for English) and `englishEdition` (`status: "confirmed" | "no-english-found" | "unresolved"`, plus `title`, `year`, `publisher`, `isbn13` when confirmed). Untranslated works stay in the catalog and on award pages but are excluded from English-default search.

### 3. Add offline unit tests

Add `scripts/import-award-records/<prize-id>.test.ts` testing your pure parser functions against representative HTML/wikitext snippets, covering:

- winners, co-winners/ties, finalists/shortlists/longlists, and no-award years
- multi-author rows and HTML/wiki markup cleanup
- coverage invariants (no placeholder titles, no leaked footnotes/templates)

### 4. Validate, build, and audit quality

```bash
npm run data:validate:raw    # Checks schema, quality rules, duplicate keys, and prizes.json integrity
npm run data:test:raw        # Runs all importer tests
npm run data:build           # Rebuilds public catalog and browse artifacts
npm run report:quality       # Checks for duplicate books, shared ISBNs, implausible years, etc.
npm run verify:fast          # Confirms typecheck + full test suite + raw check pass
```

If `npm run data:build` or `npm run report:quality` surfaces:
- **Duplicate books across prizes:** Add a canonical mapping in `sources/book-aliases.json` (or mark false-positive pairs in `sources/book-distinct-pairs.json`).
- **Malformed title/author/year in raw data:** Fix the importer (preferred) or add a documented override in `sources/curation.json`.
- **Slug changes on existing books:** If a fuller title changes a published book's slug, add a permanent redirect entry to `sources/book-redirects.json` (loaded automatically by `next.config.ts`). Note that `scripts/build/title-resolver.ts` only auto-collapses shorter titles across explicit subtitle/edition boundaries within the same `bookType` and respects `sources/book-distinct-pairs.json`.

## Staging Extractors (`scripts/staging/`)

`scripts/staging/` contains Python staging scripts used for batch extraction of international and non-US/UK/CA anglophone awards (`sources/international-awards.staging.json`, `sources/anglophone-awards.staging.json`) and English-edition resolution before import into `data/raw/award-records/`. Prefer TypeScript importers under `scripts/import-award-records/` for new standalone prizes so everything stays within one toolchain and test suite.
