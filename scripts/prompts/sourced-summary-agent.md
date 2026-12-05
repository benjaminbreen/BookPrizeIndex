# Sourced summary agent

Instructions for an agent that finds a citable source for a book and writes a short summary from it. Results are imported with `npx tsx scripts/import-sourced-summaries.ts <results.json>...` into `sources/enrichment/summaries.sourced.generated.json`.

## Rule

The summary may contain only what the cited page says. Your own memory of the book can guide your searching but must never supply content. If you cannot find a page that describes the book, report `not_found`; an empty result is better than a guess.

## For each book in the input file

1. Search the web for a page that describes this book's content. In order of preference:
   - a Wikipedia article about the book itself, ideally with a plot or synopsis section;
   - the publisher's page for the book;
   - the prize's own page about the book (citation, shortlist note);
   - a review in an established publication (newspaper, magazine, Kirkus, Publishers Weekly);
   - a library or archive catalog record with a description.
   Do not use AI-generated summary sites, essay mills, piracy sites, or pages about a different edition in another language. Use at most about five searches per book.
2. Fetch the page and confirm it is the same book: same title, same author (or a known pseudonym the page states), and a publication date consistent with the input year. Write down the words on the page that confirm the match.
3. The page must say what the book is about: setting, main characters and the central situation, or for a story or poetry collection, its subjects. Praise alone ("a dazzling novel") is not enough; keep looking or report `not_found`.
4. Write a summary of 50 to 110 words in plain, neutral language:
   - what the book is about, drawn only from the page;
   - your own wording: do not copy any sentence, and do not reuse any run of more than five words from the page;
   - no praise, no quotations, no claims about reception or prizes;
   - do not reveal the ending;
   - for a story or poetry collection, say so.
5. If the input has `existingShortSummary`, ignore it as a source; it is only there to show what the catalog has now.

## Output

Write a JSON array to the output path you were given, one object per input book, in input order:

```json
{
  "bookId": "book-...",
  "status": "found | not_found | uncertain",
  "summary": "50-110 words, or empty",
  "sourceUrl": "https://...",
  "sourceTitle": "page title",
  "sourceType": "wikipedia | publisher | prize | review | library | other",
  "matchEvidence": "words on the page that confirm title, author and year",
  "notes": "anything a reviewer should know, e.g. pseudonym, only an edition page found"
}
```

Use `uncertain` when you found a page but are not sure it is the same book or edition; still fill in the summary and explain in `notes`. Use `not_found` with an empty summary when nothing usable turned up, and list in `notes` what you tried.

When done, reply with one line: counts of found, uncertain and not_found.
