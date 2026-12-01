import assert from "node:assert/strict";
import test from "node:test";
import { cleanCatalogSummary, cleanDisplaySummary } from "./summary-cleaning";

test("cleanDisplaySummary strips leading promotional blurbs while keeping descriptive text", () => {
  const raw = "NEW YORK TIMES BESTSELLER • WINNER OF THE PULITZER PRIZE. In Milwaukee, eight families struggle with eviction and housing instability.";
  assert.equal(
    cleanDisplaySummary(raw),
    "In Milwaukee, eight families struggle with eviction and housing instability.",
  );
});

test("cleanCatalogSummary trims provider-truncated summaries at the last complete sentence", () => {
  const sentence = "This is a complete descriptive sentence about a historical event and its long consequences. ";
  const truncated = `${sentence.repeat(10)}And then a cut-off clause without punctuation`;
  const cleaned = cleanCatalogSummary(truncated);
  assert.ok(cleaned);
  assert.ok(cleaned.endsWith("."));
  assert.ok(!cleaned.includes("cut-off clause"));
});
