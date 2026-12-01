import type { LibraryShelfArtifact, LibraryShelfNeighborhood } from "./library-shelf-types";

/**
 * Build a lookup for the books shelved on either side of a book. Kept free of
 * data imports so the build can bake neighbourhoods into static book-detail
 * files from the shelf it has just computed.
 */
export function createShelfNeighborhoodLookup(shelf: LibraryShelfArtifact) {
  const positionByBookId = new Map(shelf.rows.map((row, index) => [row.id, index]));
  return (bookId: string, radius = 3): LibraryShelfNeighborhood | undefined => {
    const position = positionByBookId.get(bookId);
    if (position === undefined) return undefined;
    return {
      selected: shelf.rows[position],
      before: shelf.rows.slice(Math.max(0, position - radius), position),
      after: shelf.rows.slice(position + 1, Math.min(shelf.rows.length, position + radius + 1)),
      position,
      total: shelf.rows.length,
    };
  };
}
