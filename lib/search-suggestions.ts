/** Subjects whose names share a word stem with the query, e.g. "gardens" finds "Gardening". */
export function subjectsMatchingQuery<T extends { label: string }>(query: string, subjects: T[]) {
  const stems = query
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length >= 4)
    .map((word) => word.replace(/(?:ies|es|s|ing|ed)$/, "").slice(0, 6))
    .filter((stem) => stem.length >= 4);
  if (!stems.length) return [];
  return subjects.filter((subject) => {
    const words = subject.label.toLowerCase().split(/[^a-z]+/);
    return words.some((word) => stems.some((stem) => word.startsWith(stem)));
  });
}
