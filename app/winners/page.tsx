import Link from "next/link";
import { data } from "@/lib/data";
import { pageMetadata } from "@/lib/site-metadata";
import { isWinningAppearance } from "@/lib/winner-cards";

export const metadata = pageMetadata({
  title: "Prize Winners by Year / The Book Prize Index",
  description: "Browse the books that won major fiction and nonfiction prizes, year by year.",
  canonical: "/winners",
});

export default function WinnersIndexPage() {
  const booksByYear = new Map<number, Set<string>>();
  for (const appearance of data.appearances) {
    if (!isWinningAppearance(appearance)) continue;
    const books = booksByYear.get(appearance.year) ?? new Set<string>();
    books.add(appearance.bookId);
    booksByYear.set(appearance.year, books);
  }
  const years = [...booksByYear.keys()].sort((a, b) => b - a);
  const decades = [...new Set(years.map((year) => Math.floor(year / 10) * 10))];

  return (
    <main className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-6 lg:px-8 lg:pt-12">
      <header className="border-b hairline pb-7">
        <p className="font-[var(--font-mono)] text-xs uppercase tracking-[0.18em] muted">Prize winners</p>
        <h1 className="mt-2 font-[var(--font-serif)] text-[2.4rem] font-light leading-none sm:text-[3.4rem]">Winners by year</h1>
        <p className="mt-4 max-w-2xl font-[var(--font-serif)] text-lg font-light leading-7 muted">
          Every book in the index that won a prize, gathered by the year it won.
        </p>
      </header>

      <div className="mt-4">
        {decades.map((decade) => (
          <section className="winners-decade" key={decade}>
            <h2 className="winners-decade-label plain-number">{decade}s</h2>
            <ol className="winners-decade-years">
              {years
                .filter((year) => Math.floor(year / 10) * 10 === decade)
                .map((year) => {
                  const count = booksByYear.get(year)?.size ?? 0;
                  return (
                    <li key={year}>
                      <Link className="winners-year-link focus-ring" href={`/winners/${year}`}>
                        <span className="winners-year-link-year plain-number">{year}</span>
                        <span className="winners-year-link-count">
                          <span className="plain-number">{count.toLocaleString("en-US")}</span> {count === 1 ? "book" : "books"}
                        </span>
                      </Link>
                    </li>
                  );
                })}
            </ol>
          </section>
        ))}
      </div>
    </main>
  );
}
