import { createGoogle } from "@ai-sdk/google";
import type { LanguageModel } from "ai";
import { EMBEDDING_DIMENSIONS } from "@/domain/shared/vector";
import { BaseAiGateway, type AiGatewayOptions, type AiModels } from "./gateway-base";

export type GeminiModels = AiModels;

export class GeminiAiGateway extends BaseAiGateway {
  protected override embedOptions(purpose: "document" | "query") {
    return {
      google: { outputDimensionality: EMBEDDING_DIMENSIONS, taskType: purpose === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT" },
    };
  }
}

export const DEFAULT_GEMINI_MODELS = {
  extract: "gemini-2.5-pro",
  classify: "gemini-2.5-flash",
  draft: "gemini-2.5-pro",
  verify: "gemini-2.5-pro",
  ocr: "gemini-2.5-flash",
  embed: "gemini-embedding-001",
} as const;

export interface GeminiGatewayOptions {
  apiKey: string;
  models?: Partial<Record<keyof AiModels, string>>;
  fetch?: typeof fetch;
  /** Overrides the OCR model; `null` disables OCR. */
  ocrModel?: LanguageModel | null;
}

export function createGeminiAiGateway(options: GeminiGatewayOptions): GeminiAiGateway {
  const google = createGoogle({ apiKey: options.apiKey, fetch: options.fetch });
  const ids = { ...DEFAULT_GEMINI_MODELS, ...options.models };
  const ocr = options.ocrModel === null ? undefined : (options.ocrModel ?? google(ids.ocr));
  const gatewayOptions: AiGatewayOptions = {
    modelName: `${ids.extract} / ${ids.draft} / ${ids.embed}`,
    models: {
      extract: google(ids.extract),
      classify: google(ids.classify),
      draft: google(ids.draft),
      verify: google(ids.verify),
      ...(ocr && { ocr }),
      embed: google.embedding(ids.embed),
    },
  };
  return new GeminiAiGateway(gatewayOptions);
}
