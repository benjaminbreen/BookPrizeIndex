/** Book detail files are static assets served by the CDN from public/book-details/. */
export const BOOK_DETAIL_PUBLIC_PATH = "/book-details";

export function isValidBookId(bookId: string) {
  return /^[a-z0-9][a-z0-9._-]*$/.test(bookId);
}

export function bookDetailUrl(bookId: string) {
  return `${BOOK_DETAIL_PUBLIC_PATH}/${encodeURIComponent(bookId)}.json`;
}
