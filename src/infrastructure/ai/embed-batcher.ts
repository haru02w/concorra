/**
 * Ollama's OpenAI-compatible embeddings endpoint hangs (no response, no error)
 * once a request carries too much text: a single input above ~1.5k chars, or a
 * batch whose inputs add up to ~800 chars. Requests are grouped well below those
 * limits and a hanging call is retried one input at a time.
 */
export const EMBED_MAX_INPUT_CHARS = 800;
export const EMBED_MAX_CHARS_PER_REQUEST = 400;
export const EMBED_MAX_INPUTS_PER_REQUEST = 8;
export const EMBED_TIMEOUT_MS = 30_000;

/** Timeout for chat calls: a big edital takes a while on a 9B model. */
export const CHAT_TIMEOUT_MS = 10 * 60_000;

export interface EmbedBatchPlanOptions {
  /** Total characters allowed per request. */
  maxChars?: number;
  /** Inputs allowed per request. */
  maxInputs?: number;
}

/** Groups texts into requests that stay under the provider's size limits. */
export function planEmbedBatches(values: string[], options: EmbedBatchPlanOptions = {}): string[][] {
  const maxChars = options.maxChars ?? EMBED_MAX_CHARS_PER_REQUEST;
  const maxInputs = options.maxInputs ?? EMBED_MAX_INPUTS_PER_REQUEST;
  const groups: string[][] = [];
  let current: string[] = [];
  let chars = 0;
  for (const value of values) {
    if (current.length && (chars + value.length > maxChars || current.length >= maxInputs)) {
      groups.push(current);
      current = [];
      chars = 0;
    }
    current.push(value);
    chars += value.length;
  }
  if (current.length) groups.push(current);
  return groups;
}
