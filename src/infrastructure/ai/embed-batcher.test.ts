import { describe, expect, it } from "vitest";
import { EMBED_MAX_CHARS_PER_REQUEST, EMBED_MAX_INPUTS_PER_REQUEST, planEmbedBatches } from "./embed-batcher";

describe("planEmbedBatches", () => {
  it("returns nothing for no inputs", () => {
    expect(planEmbedBatches([])).toEqual([]);
  });

  it("keeps a request under the character budget", () => {
    const values = ["a".repeat(400), "b".repeat(400), "c".repeat(400)];
    const groups = planEmbedBatches(values, { maxChars: EMBED_MAX_CHARS_PER_REQUEST });
    expect(groups).toEqual([["a".repeat(400)], ["b".repeat(400)], ["c".repeat(400)]]);
  });

  it("packs short inputs together", () => {
    const values = ["a".repeat(100), "b".repeat(100), "c".repeat(100)];
    expect(planEmbedBatches(values, { maxChars: 600 })).toEqual([values]);
  });

  it("caps the number of inputs per request", () => {
    const values = Array.from({ length: 40 }, () => "x");
    const groups = planEmbedBatches(values, { maxChars: 1_000, maxInputs: EMBED_MAX_INPUTS_PER_REQUEST });
    expect(groups).toHaveLength(Math.ceil(values.length / EMBED_MAX_INPUTS_PER_REQUEST));
    expect(groups[0]).toHaveLength(EMBED_MAX_INPUTS_PER_REQUEST);
    expect(groups.flat()).toEqual(values);
  });

  it("puts an oversized input alone instead of dropping it", () => {
    const huge = "a".repeat(5_000);
    expect(planEmbedBatches(["small", huge, "small"])).toEqual([["small"], [huge], ["small"]]);
  });

  it("preserves order", () => {
    const values = Array.from({ length: 25 }, (_, i) => `${i}`.repeat(40));
    expect(planEmbedBatches(values, { maxChars: 200, maxInputs: 4 }).flat()).toEqual(values);
  });
});
