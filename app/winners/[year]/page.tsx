import { ArrowLeft, ArrowRight } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WinnerWall } from "@/components/winner-wall";
import { appearancesByAwardId, awardsById, booksById, data } from "@/lib/data";
import { pageMetadata } from "@/lib/site-metadata";
import { isWinningAppearance, winnerCards, winnerYears } from "@/lib/winner-cards";

const years = winnerYears(data.appearances);
const latestYear = years.at(-1);

export const dynamicParams = false;

export function generateStaticParams() {
  return years.map((year) => ({ year: String(year) }));
}

type PageProps = {
  params: Promise<{ year: string }>;
};

export async function generateMetadata({ params }: PageProps) {
  const { year } = await params;
  return pageMetadata({
    title: `${year} Prize Winners / The Book Prize Index`,
    description: `Every book in The Book Prize Index that won a major fiction or nonfiction prize in ${year}.`,
    canonical: `/winners/${year}`,
  });
}

export default async function WinnersYearPage({ params }: PageProps) {
  const year = Number((await params).year);
  if (!years.includes(year)) notFound();

  const wins = data.appearances.filter((appearance) => appearance.year === year && isWinningAppearance(appearance));
  const winners = winnerCards(wins, { booksById, awardsById, appearancesByAwardId });
  // Categories of one prize (all the Pulitzers, say) count as one prize here.
  const prizeCount = new Set(wins.map((appearance) => awardsById.get(appearance.awardId)?.programId ?? appearance.awardId)).size;
  const index = years.indexOf(year);
  const previousYear = years[index - 1];
  const nextYear = years[index + 1];

  return (
    <main className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-6 lg:px-8 lg:pt-12">
      <header className="winners-year-head">
        <div>
          <p className="font-[var(--font-mono)] text-xs uppercase tracking-[0.18em] muted">Prize winners</p>
          <h1 className="mt-2 font-[var(--font-serif)] text-[2.4rem] font-light leading-none sm:text-[3.4rem]">
            <span className="plain-number">{year}</span> winners
          </h1>
          <p className="mt-4 max-w-2xl font-[var(--font-serif)] text-lg font-light leading-7 muted">
            <span className="plain-number">{winners.length.toLocaleString("en-US")}</span> winning {winners.length === 1 ? "book" : "books"} from{" "}
            <span className="plain-number">{prizeCount.toLocaleString("en-US")}</span> {prizeCount === 1 ? "prize" : "prizes"} in {year}.
            {year === latestYear ? " Prizes are announced through the year, so this list grows as new winners are added." : null}
          </p>
        </div>
        <nav aria-label="Other years" className="winners-year-nav">
          {previousYear ? (
            <Link className="winners-year-step focus-ring" href={`/winners/${previousYear}`}>
              <ArrowLeft aria-hidden="true" size={15} />
              <span className="plain-number">{previousYear}</span>
            </Link>
          ) : null}
          {nextYear ? (
            <Link className="winners-year-step focus-ring" href={`/winners/${nextYear}`}>
              <span className="plain-number">{nextYear}</span>
              <ArrowRight aria-hidden="true" size={15} />
            </Link>
          ) : null}
        </nav>
      </header>

      <div className="mt-10">
        <WinnerWall initialCount={winners.length} winners={winners} />
      </div>
    </main>
  );
}
