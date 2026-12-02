"use client";

import { type ImgHTMLAttributes, useEffect, useRef, useState } from "react";

/**
 * A book cover that fades in once it has loaded, instead of popping in line by
 * line. Cached covers that finished before hydration show at once.
 */
export function CoverImg({ className = "", onLoad, alt = "", ...props }: ImgHTMLAttributes<HTMLImageElement>) {
  const ref = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const image = ref.current;
    if (image?.complete && image.naturalWidth > 0) setLoaded(true);
  }, [props.src]);

  return (
    // eslint-disable-next-line @next/next/no-img-element -- covers are pre-sized static thumbnails
    <img
      {...props}
      alt={alt}
      className={`cover-img ${loaded ? "cover-img-loaded" : ""} ${className}`.trim()}
      onLoad={(event) => {
        setLoaded(true);
        onLoad?.(event);
      }}
      ref={ref}
    />
  );
}

/** A plain typographic cover for books with no cover image: title and author on a paper panel. */
export function TypographicCover({
  title,
  author,
  className = "",
  size = "large",
}: {
  title: string;
  author?: string;
  className?: string;
  size?: "large" | "medium";
}) {
  return (
    <div className={`typographic-cover typographic-cover-${size} ${className}`.trim()} role="img" aria-label={`No cover image for ${title}`}>
      <p className="typographic-cover-title">{title}</p>
      {author ? <p className="typographic-cover-author">{author}</p> : null}
    </div>
  );
}
