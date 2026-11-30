/**
 * The remote Ollama host is reached through a path with a ~1.2 kB MTU: an HTTP
 * request whose body passes ~950 bytes is silently dropped and hangs forever
 * (no response, no error). Measured on the OpenAI-compatible endpoint: a 965 B
 * body answers in ~50 ms, a 1.065 B body never answers. Requests are therefore
 * sized in UTF-8 bytes, well under that limit, and a hanging call is retried
 * one input at a time.
 *
 * Why bytes and not characters: Portuguese accents and CJK take 2–3 bytes per
 * character, so a "400 char" request can exceed the safe body size.
 */
export const EMBED_MAX_INPUT_BYTES = 600;
export const EMBED_MAX_BYTES_PER_REQUEST = 600;
export const EMBED_MAX_INPUTS_PER_REQUEST = 8;
/** A hung request never recovers: fail fast and retry instead of waiting a minute. */
export const EMBED_TIMEOUT_MS = 15_000;

/** Timeout for chat calls: prompts are small, so a slow answer means trouble. */
export const CHAT_TIMEOUT_MS = 3 * 60_000;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** UTF-8 length of a string (characters ≠ bytes). */
export function byteLength(value: string): number {
  return encoder.encode(value).byteLength;
}

/** Truncates to at most `maxBytes` UTF-8 bytes without splitting a character. */
export function truncateUtf8(value: string, maxBytes: number): string {
  const encoded = encoder.encode(value);
  if (encoded.byteLength <= maxBytes) return value;
  // Walk back to the start of the code point that would be cut in half.
  let end = maxBytes;
  while (end > 0 && (encoded[end] & 0xc0) === 0x80) end--;
  return decoder.decode(encoded.subarray(0, end));
}

export interface EmbedBatchPlanOptions {
  /** Total UTF-8 bytes allowed per request. */
  maxBytes?: number;
  /** Inputs allowed per request. */
  maxInputs?: number;
}

/** Groups texts into requests that stay under the provider's body-size limits. */
export function planEmbedBatches(values: string[], options: EmbedBatchPlanOptions = {}): string[][] {
  const maxBytes = options.maxBytes ?? EMBED_MAX_BYTES_PER_REQUEST;
  const maxInputs = options.maxInputs ?? EMBED_MAX_INPUTS_PER_REQUEST;
  const groups: string[][] = [];
  let current: string[] = [];
  let bytes = 0;
  for (const value of values) {
    const size = byteLength(value);
    // An oversized input goes alone (callers truncate first; this keeps it whole).
    if (current.length && (bytes + size > maxBytes || current.length >= maxInputs)) {
      groups.push(current);
      current = [];
      bytes = 0;
    }
    current.push(value);
    bytes += size;
  }
  if (current.length) groups.push(current);
  return groups;
}
