import { appearancesByAwardId, awardProgramsBySlug, awardsBySlug, booksById, data } from "@/lib/data";
import { loadShareCovers, renderShareCard, SHARE_CARD_SIZE } from "@/lib/share-card";
import type { AwardAppearance, Book } from "@/lib/types";

export const runtime = "nodejs";
export const revalidate = 86400;
export const alt = "A book prize on The Book Prize Index";
export const size = SHARE_CARD_SIZE;
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const program = awardProgramsBySlug.get(slug);
  const award = awardsBySlug.get(slug);
  const categories = program ? data.awards.filter((item) => item.programId === program.id) : [];
  const useProgram = program && categories.length > 1;
  const awardIds = useProgram ? categories.map((item) => item.id) : award ? [award.id] : [];
  const name = useProgram ? program.name : award?.name ?? "Book prize";
  const organization = useProgram ? program.organization : award?.organization;

  const appearances = awardIds.flatMap((id) => appearancesByAwardId.get(id) ?? []);
  const winners = appearances.filter(isWin).sort((a, b) => b.year - a.year);
  const years = appearances.map((appearance) => appearance.year);
  const span = years.length ? `${Math.min(...years)}–${Math.max(...years)}` : "";
  const winnerBooks = uniqueBooks(winners);
  const coverBooks = [...winnerBooks.filter((book) => book.thumbnailUrl), ...winnerBooks.filter((book) => !book.thumbnailUrl)];

  const lines = [
    winners.length ? `${winners.length} ${winners.length === 1 ? "winner" : "winners"}${span ? `, ${span}` : ""}` : "",
    `${appearances.length} sourced ${appearances.length === 1 ? "record" : "records"}`,
    useProgram ? `${categories.length} categories` : "",
  ].filter(Boolean);
  const latest = winners[0] ? booksById.get(winners[0].bookId) : undefined;

  return renderShareCard({
    eyebrow: "Book prize",
    title: name,
    subtitle: organization,
    lines,
    covers: await loadShareCovers(coverBooks, 5),
    coverLayout: "fan",
    footer: latest ? `Latest winner: ${latest.title}` : "Winners, finalists and shortlists",
  });
}

function isWin(appearance: AwardAppearance) {
  return appearance.status === "winner" || appearance.status === "co_winner";
}

function uniqueBooks(appearances: AwardAppearance[]) {
  const seen = new Set<string>();
  const books: Book[] = [];
  for (const appearance of appearances) {
    if (seen.has(appearance.bookId)) continue;
    seen.add(appearance.bookId);
    const book = booksById.get(appearance.bookId);
    if (book) books.push(book);
  }
  return books;
}
