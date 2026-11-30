import { describe, expect, it } from "vitest";
import { byteLength, EMBED_MAX_BYTES_PER_REQUEST, EMBED_MAX_INPUTS_PER_REQUEST, planEmbedBatches, truncateUtf8 } from "./embed-batcher";

describe("planEmbedBatches", () => {
  it("returns nothing for no inputs", () => {
    expect(planEmbedBatches([])).toEqual([]);
  });

  it("keeps a request under the byte budget", () => {
    const values = ["a".repeat(400), "b".repeat(400), "c".repeat(400)];
    const groups = planEmbedBatches(values, { maxBytes: EMBED_MAX_BYTES_PER_REQUEST });
    expect(groups).toEqual([["a".repeat(400)], ["b".repeat(400)], ["c".repeat(400)]]);
  });

  it("measures accented text by UTF-8 bytes, not characters", () => {
    // 300 accented characters are 600 bytes: two of them do not fit together.
    const value = "ç".repeat(300);
    expect(byteLength(value)).toBe(600);
    expect(planEmbedBatches([value, value]).map((group) => group.length)).toEqual([1, 1]);
  });

  it("packs short inputs together", () => {
    const values = ["a".repeat(100), "b".repeat(100), "c".repeat(100)];
    expect(planEmbedBatches(values, { maxBytes: 600 })).toEqual([values]);
  });

  it("caps the number of inputs per request", () => {
    const values = Array.from({ length: 40 }, () => "x");
    const groups = planEmbedBatches(values, { maxBytes: 1_000, maxInputs: EMBED_MAX_INPUTS_PER_REQUEST });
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
    expect(planEmbedBatches(values, { maxBytes: 200, maxInputs: 4 }).flat()).toEqual(values);
  });
});

describe("truncateUtf8", () => {
  it("returns the value untouched when it fits", () => {
    expect(truncateUtf8("cadeiras", 100)).toBe("cadeiras");
  });

  it("never splits a multi-byte character", () => {
    const value = "ç".repeat(10); // 20 bytes
    const truncated = truncateUtf8(value, 7);
    expect(byteLength(truncated)).toBeLessThanOrEqual(7);
    expect(truncated).toBe("ççç");
  });

  it("never splits a surrogate pair", () => {
    const truncated = truncateUtf8("a😀b", 5); // 'a' + 4-byte emoji
    expect(truncated).toBe("a😀");
  });

  it("handles an empty string", () => {
    expect(truncateUtf8("", 10)).toBe("");
  });
});
