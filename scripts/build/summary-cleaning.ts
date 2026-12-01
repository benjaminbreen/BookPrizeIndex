import { clean } from "./text";

export function cleanDisplaySummary(summary?: string) {
  const normalized = cleanCatalogSummary(summary);
  if (!normalized) return undefined;

  const embeddedStart = findEmbeddedSummaryStart(normalized);
  if (embeddedStart) return removePromotionalSummaryBlocks(embeddedStart);

  const sentences = splitSummarySentences(normalized);
  const startIndex = findSummaryStartIndex(sentences);
  const cleaned = removePromotionalSummaryBlocks(sentences.slice(startIndex).join(" "));
  return cleaned || normalized;
}

export function cleanCatalogSummary(summary?: string) {
  const normalized = clean(summary);
  if (!normalized) return undefined;
  const maxLength = 1400;
  const clipped = normalized.slice(0, maxLength).trim();
  const looksProviderTruncated = normalized.length > maxLength
    || [900, 1400].includes(normalized.length)
    || (normalized.length >= 880 && !/[.!?]["'’”)]?$/.test(normalized));
  if (!looksProviderTruncated) return normalized;
  const sentenceEnds = [...clipped.matchAll(/[.!?]["'’”)]?(?=\s|$)/g)];
  const lastSentenceEnd = sentenceEnds.at(-1)?.index;
  if (lastSentenceEnd !== undefined && lastSentenceEnd >= Math.min(360, Math.floor(clipped.length * 0.48))) {
    const punctuationLength = sentenceEnds.at(-1)?.[0].length ?? 1;
    return clipped.slice(0, lastSentenceEnd + punctuationLength).trim();
  }
  return `${clipped.replace(/\s+\S*$/, "").replace(/[,;:\s]+$/, "")}…`;
}

function findEmbeddedSummaryStart(summary: string) {
  const candidatePattern = /(?:^|[•|]\s*|[.!?]\s+|\b\d{4}\s+)(the|a|an|in|on|from|when|as|this|with|at|for)\b/gi;
  for (const match of summary.matchAll(candidatePattern)) {
    const start = (match.index ?? 0) + match[0].length - match[1].length;
    const candidate = summary.slice(start).trim();
    const firstSentence = splitSummarySentences(candidate)[0] ?? candidate.slice(0, 260);
    if (isDescriptiveSummarySentence(firstSentence)) return candidate;
  }
  return undefined;
}

function removePromotionalSummaryBlocks(summary: string) {
  return clean(summary)
    .replace(
      /\s+(?:winner|finalist|shortlisted|longlisted|recipient|one of the|a new york times|new york times bestseller|national book award winner)\b[\s\S]*?(?=\b(?:in|on)\s+(?:\d{3,4}|[A-Z]))/gi,
      " ",
    )
    .replace(/\s+[“"][^”"]{12,260}[”"]\s*[—-]\s*[^.?!]+[.?!]?/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function splitSummarySentences(summary: string) {
  const protectedSummary = summary
    .replace(/\bMr\./g, "Mr<prd>")
    .replace(/\bMrs\./g, "Mrs<prd>")
    .replace(/\bMs\./g, "Ms<prd>")
    .replace(/\bDr\./g, "Dr<prd>")
    .replace(/\bProf\./g, "Prof<prd>")
    .replace(/\bSt\./g, "St<prd>")
    .replace(/\bU\.S\./g, "U<prd>S<prd>")
    .replace(/\bU\.K\./g, "U<prd>K<prd>")
    .replace(/\be\.g\./g, "e<prd>g<prd>")
    .replace(/\bi\.e\./g, "i<prd>e<prd>");
  return protectedSummary
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"'“‘])/)
    .map((sentence) => sentence.replace(/<prd>/g, ".").trim())
    .filter(Boolean);
}

function findSummaryStartIndex(sentences: string[]) {
  const firstDescriptive = sentences.findIndex(isDescriptiveSummarySentence);
  if (firstDescriptive >= 0) return firstDescriptive;
  const firstNonPromo = sentences.findIndex((sentence) => !isPromotionalSummarySentence(sentence));
  return firstNonPromo >= 0 ? firstNonPromo : 0;
}

function isDescriptiveSummarySentence(sentence: string) {
  const text = sentence.trim();
  const lower = text.toLowerCase();
  if (!text || isPromotionalSummarySentence(text)) return false;
  if (/[“”"]\s*[—-]\s*[A-Z]/.test(text)) return false;
  return (
    lower.startsWith("the ") ||
    lower.startsWith("a ") ||
    lower.startsWith("an ") ||
    lower.startsWith("in ") ||
    lower.startsWith("on ") ||
    lower.startsWith("from ") ||
    lower.startsWith("when ") ||
    lower.startsWith("as ") ||
    lower.startsWith("this ") ||
    lower.startsWith("with ") ||
    lower.startsWith("at ") ||
    lower.startsWith("for ")
  );
}

function isPromotionalSummarySentence(sentence: string) {
  const text = sentence.trim();
  const lower = text.toLowerCase();
  if (!text) return true;
  if (/^[“"‘']/.test(text)) return true;
  if (/[”"']\s*[—-]\s*[A-Z]/.test(text)) return true;
  if (/^(winner|finalist|shortlisted|longlisted|nominated|recipient)\b/i.test(text)) return true;
  if (/^(national book award|new york times|usa today|washington post|wall street journal|publishers weekly|kirkus reviews|library journal)\b/i.test(text)) return true;
  if (/^(a|an|one of)\s+(.{0,80})\b(best|notable|editors['’]? choice|favorite|most anticipated|top)\b/i.test(text)) return true;
  if (/^(named|selected|chosen)\s+(.{0,60})\b(best|notable|favorite)\b/i.test(text)) return true;
  if (/^(praise for|acclaim for|advance praise|reviews for)\b/i.test(text)) return true;
  if (/^(new york times|international|national|instant)?\s*bestseller\b/i.test(text)) return true;
  if (/^\*?\s*(?:winner|finalist|shortlisted|longlisted)\b/i.test(text)) return true;
  if (lower.includes("best book of") || lower.includes("best books of") || lower.includes("editors' choice") || lower.includes("editors’ choice")) return true;
  return false;
}
