import { AUTHOR_URL, RES_OBSCURA_URL } from "@/lib/support-links";

/**
 * The byline used across Benjamin Breen's projects (it matches Wordes of their Language):
 * "Made by", the name linking to his site, and a round Res Obscura badge linking to the newsletter.
 */
export function MadeBy({ className = "" }: { className?: string }) {
  return (
    <p className={`made-by ${className}`.trim()}>
      <span>Made by</span>
      <a className="made-by-name focus-ring" href={AUTHOR_URL} rel="author">
        Benjamin Breen
      </a>
      <a aria-label="Res Obscura" className="made-by-badge focus-ring" href={RES_OBSCURA_URL} title="Res Obscura">
        {/* A 5 KB badge, so a plain img; next/image adds nothing here. */}
        <img alt="" height={28} src="/res-obscura.webp" width={28} />
      </a>
    </p>
  );
}
