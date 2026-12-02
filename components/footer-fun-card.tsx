"use client";

import { ArrowUpRight, Shuffle } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { GalaxyPreview, TalksPreview } from "@/components/fun-preview-art";
import { type FunExperiment, type FunPreviews, LIVE_FUN_EXPERIMENTS } from "@/lib/fun-experiments";

let previewsRequest: Promise<FunPreviews> | null = null;

/** The preview file is about 25 KB; it loads once, when the footer comes near the screen. */
function loadPreviews() {
  previewsRequest ??= fetch("/fun/previews.json").then((response) => {
    if (!response.ok) throw new Error(`Previews returned ${response.status}`);
    return response.json() as Promise<FunPreviews>;
  });
  previewsRequest.catch(() => {
    previewsRequest = null;
  });
  return previewsRequest;
}

function randomOtherIndex(exclude: number[]) {
  const choices = LIVE_FUN_EXPERIMENTS.map((_, index) => index).filter((index) => !exclude.includes(index));
  return choices[Math.floor(Math.random() * choices.length)] ?? 0;
}

/**
 * A small footer card that shows one of the "For fun" experiments at random, with a
 * thumbnail of it, and a button to shuffle to another. It skips the experiment you are on.
 */
export function FooterFunCard({ className = "" }: { className?: string }) {
  const pathname = usePathname();
  const cardRef = useRef<HTMLDivElement>(null);
  // Picked after mounting, so the server and browser render the same thing first.
  const [index, setIndex] = useState<number | null>(null);
  const [previews, setPreviews] = useState<FunPreviews | null>(null);
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    const current = LIVE_FUN_EXPERIMENTS.findIndex((experiment) => experiment.href === pathname);
    setIndex(randomOtherIndex(current >= 0 ? [current] : []));
  }, [pathname]);

  useEffect(() => {
    const card = cardRef.current;
    if (!card || previews) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer.disconnect();
        loadPreviews().then(setPreviews).catch(() => undefined);
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(card);
    return () => observer.disconnect();
  }, [previews]);

  const experiment = index === null ? null : LIVE_FUN_EXPERIMENTS[index];

  function shuffle() {
    if (index === null) return;
    const current = LIVE_FUN_EXPERIMENTS.findIndex((item) => item.href === pathname);
    setIndex(randomOtherIndex([index, ...(current >= 0 ? [current] : [])]));
    setTurn((value) => value + 1);
  }

  return (
    <div className={`footer-fun ${className}`.trim()} ref={cardRef}>
      {experiment ? (
        <div className="footer-fun-body" key={turn}>
          <Link className="footer-fun-link focus-ring" href={experiment.href}>
            <span aria-hidden="true" className="footer-fun-thumb">
              {previews ? <PreviewArt experiment={experiment} previews={previews} /> : null}
            </span>
            <span className="footer-fun-text">
              <span className="footer-fun-eyebrow">For fun</span>
              <span className="footer-fun-title">
                {experiment.title}
                <ArrowUpRight aria-hidden="true" className="footer-fun-arrow" size={15} />
              </span>
              <span className="footer-fun-description">{experiment.description}</span>
            </span>
          </Link>
        </div>
      ) : (
        <div aria-hidden="true" className="footer-fun-body footer-fun-placeholder" />
      )}
      <button
        aria-label="Show another experiment"
        className="footer-fun-shuffle focus-ring"
        disabled={index === null}
        onClick={shuffle}
        title="Show another experiment"
        type="button"
      >
        <Shuffle aria-hidden="true" size={14} />
      </button>
    </div>
  );
}

function PreviewArt({ experiment, previews }: { experiment: FunExperiment; previews: FunPreviews }) {
  if (experiment.preview === "galaxy") return <GalaxyPreview dots={previews.galaxy.dots} />;
  if (experiment.preview === "talks") return <TalksPreview {...previews.talks} />;
  const covers = previews[experiment.preview]?.covers ?? [];
  return (
    <span className={`footer-fun-covers ${experiment.preview === "spectrum" ? "footer-fun-covers-spectrum" : ""}`}>
      {covers.slice(0, experiment.preview === "spectrum" ? 36 : 12).map((cover, coverIndex) => (
        <img alt="" decoding="async" key={`${cover}-${coverIndex}`} loading="lazy" src={cover} />
      ))}
    </span>
  );
}
