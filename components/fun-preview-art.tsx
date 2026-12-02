import type { FunPreviews } from "@/lib/fun-experiments";

/**
 * A sampled dot field standing in for the full projection. Colour cycles the
 * categorical palette by subject index so clusters read as clusters, matching what
 * the experiment itself shows.
 */
export function GalaxyPreview({ dots }: { dots: FunPreviews["galaxy"]["dots"] }) {
  return (
    // Window centred on the projection's y median (~0.40) rather than on 0.5. A
    // square viewBox cropped to this short band would sit above the dense middle and
    // leave the lower half empty.
    <svg className="h-full w-full" preserveAspectRatio="xMidYMid slice" viewBox="0 15 100 50">
      {dots.map(([x, y, subjectIndex], index) => (
        <circle
          cx={x * 100}
          cy={y * 100}
          fill={`var(--chart-cat-${(subjectIndex % 10) + 1})`}
          fillOpacity={0.72}
          key={index}
          r={0.85}
        />
      ))}
    </svg>
  );
}

/**
 * The claim wedge in miniature: one bar per year, length proportional to that year's
 * book count, segmented by stance. Same shape the experiment opens with.
 */
export function TalksPreview({ rows, maxRow }: FunPreviews["talks"]) {
  return (
    <svg className="h-full w-full" preserveAspectRatio="none" viewBox={`0 0 ${maxRow} ${rows.length}`}>
      {rows.map((segments, rowIndex) => {
        let offset = 0;
        return segments.map((width, stanceIndex) => {
          const x = offset;
          offset += width;
          return width ? (
            <rect
              fill={`var(--chart-cat-${(stanceIndex % 10) + 1})`}
              fillOpacity={stanceIndex === segments.length - 1 ? 0.18 : 0.85}
              height={0.85}
              key={`${rowIndex}-${stanceIndex}`}
              width={width}
              x={x}
              y={rowIndex}
            />
          ) : null;
        });
      })}
    </svg>
  );
}
