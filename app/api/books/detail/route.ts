import { bookDetailUrl, isValidBookId } from "@/lib/book-detail-url";

/**
 * Book details are static files at /book-details/<bookId>.json. This route only
 * redirects there, for browsers still running a build that called it.
 */
export function GET(request: Request) {
  const bookId = new URL(request.url).searchParams.get("id")?.trim();
  if (!bookId || !isValidBookId(bookId)) return Response.json({ error: "A valid book id is required." }, { status: 400 });
  return Response.redirect(new URL(bookDetailUrl(bookId), request.url), 308);
}
