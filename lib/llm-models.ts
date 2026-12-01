/**
 * Central registry of the LLM models this project calls, and their list prices.
 *
 * Model ids were previously hardcoded in five places, which made a swap a hunt
 * rather than a one-line change. Prices are USD per 1M tokens as of August 2026;
 * they drive the `--budget-usd` guards, so a stale entry silently mis-reports spend.
 */

export type LlmModelId =
  | "gpt-4o-mini"
  | "gpt-5.4-nano"
  | "gpt-5.6-luna"
  | "gpt-6-luna"
  | "gemini-3.5-flash";

export type LlmPricing = {
  /** USD per 1M input tokens. */
  input: number;
  /** USD per 1M cached input tokens, when the provider bills cache hits separately. */
  cachedInput?: number;
  /** USD per 1M output tokens. Reasoning tokens bill as output. */
  output: number;
};

export const LLM_PRICING: Record<string, LlmPricing> = {
  "gpt-4o-mini": { input: 0.15, cachedInput: 0.075, output: 0.6 },
  "gpt-5.4-nano": { input: 0.2, cachedInput: 0.02, output: 1.25 },
  "gpt-5.6-luna": { input: 0.2, output: 1.2 },
  // December 2026, from third-party listings; not yet confirmed on OpenAI's own
  // pricing page. Confirm before a large run, since this drives the budget guards.
  "gpt-6-luna": { input: 0.1, cachedInput: 0.01, output: 0.5 },
  "text-embedding-3-small": { input: 0.02, output: 0 },
  "text-embedding-3-large": { input: 0.13, output: 0 },
};

/**
 * Cheap, high-volume classification. Left on gpt-4o-mini deliberately: it is
 * cheaper than gpt-5.6-luna on both input (0.15 vs 0.20) and output (0.60 vs 1.20),
 * so moving these would raise cost, not lower it.
 */
export const CLASSIFICATION_MODEL = "gpt-4o-mini" as const satisfies LlmModelId;

/**
 * Default model for query interpretation and staging enrichment.
 *
 * Moved from gpt-5.4-nano in December 2026. On the 24-query search set, with
 * reasoning off (see QUERY_REASONING_EFFORT), it scored NDCG@10 0.282 against
 * nano's 0.266, at the same speed. On the English-edition resolver's 23
 * hand-checked cases it had 100% precision against nano's 86%, with the same recall.
 * Both sets are small, so read this as "at least as good, and cheaper".
 */
export const DEFAULT_REASONING_MODEL = "gpt-6-luna" as const satisfies LlmModelId;

/**
 * Selectable alternative for query interpretation on the site. On the 24-query
 * search set (December 2026) it scored NDCG@10 0.273, close to gpt-6-luna, but its
 * default reasoning makes it about twice as slow, and it costs more.
 */
export const ALTERNATE_REASONING_MODEL = "gpt-5.6-luna" as const satisfies LlmModelId;

/**
 * The previous default, kept as the baseline that `npm run models:compare`
 * measures new models against. To try a new model, add it to LlmModelId and
 * LLM_PRICING, then pass it with --models.
 */
export const BASELINE_REASONING_MODEL = "gpt-5.4-nano" as const satisfies LlmModelId;

export type ReasoningEffort = "none" | "low" | "medium" | "high";

/**
 * Reasoning effort for live query interpretation, where a person is waiting.
 * gpt-5.4-nano does no reasoning by default. gpt-6-luna reasons by default, which
 * took its median interpretation from about 0.9 s to 3.9 s in December 2026
 * without a clear gain in ranking quality, so it runs with reasoning off.
 * Models not listed use the provider's default.
 */
export const QUERY_REASONING_EFFORT: Partial<Record<LlmModelId, ReasoningEffort>> = {
  "gpt-6-luna": "none",
};

/**
 * Human-facing names for the model ids, so user-visible credits stay tied to the id
 * recorded in the data rather than being typed out per page. Unknown ids fall through
 * to the raw id, which is wrong-looking enough to notice but never blank.
 */
const LLM_DISPLAY_NAMES: Record<string, string> = {
  "gpt-4o-mini": "GPT-4o mini",
  "gpt-5.4-nano": "GPT-5.4 Nano",
  "gpt-5.6-luna": "GPT-5.6 Luna",
  "gpt-6-luna": "GPT-6 Luna",
  "gemini-3.5-flash": "Gemini 3.5 Flash",
};

export function llmDisplayName(model: string) {
  return LLM_DISPLAY_NAMES[model] ?? model;
}

export function llmCostUsd(model: string, inputTokens: number, outputTokens: number) {
  const price = LLM_PRICING[model];
  if (!price) throw new Error(`No pricing recorded for model ${model}`);
  return (inputTokens * price.input + outputTokens * price.output) / 1_000_000;
}
