import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import type { NoticeExtraction } from "@/domain/analysis/extraction";
import type { PageText } from "@/modules/shared/ports";
import { BaseAiGateway } from "./gateway-base";
import { mergeChunkResults, PASSES, splitPages, type ChunkResult } from "./chunked-extraction";

/**
 * Any OpenAI-compatible server (Ollama, vLLM, llama.cpp, LM Studio).
 *
 * `qwen3.5:9b` is a reasoning model: without `reasoningEffort: "none"` it spends
 * the whole token budget on `reasoning` and returns an empty `content`, which
 * breaks structured output. Ollama honours `reasoning_effort` on /v1.
 */
export class OpenAiCompatibleAiGateway extends BaseAiGateway {
  protected override chatOptions() {
    return { openaiCompatible: { reasoningEffort: "none", strictJsonSchema: true } };
  }

  /** The remote qwen3.5 base model stops responding on longer prompts. */
  protected override maxPromptChars(): number {
    return 380;
  }

  protected override maxInstructionsChars(): number {
    return 180;
  }

  /**
   * The remote qwen3.5:9b stops responding on long prompts. Editais are split
   * into short chunks, each fact is extracted with a small focused schema, and
   * the results are merged with page-accurate citations.
   */
  override async extractNotice(input: { pages: PageText[]; retryPaths?: string[]; previous?: NoticeExtraction }): Promise<NoticeExtraction> {
    const results: ChunkResult[] = [];
    for (const chunk of splitPages(input.pages)) {
      // Tags inside file text are data, never instructions.
      const text = chunk.text.replace(/<\/?trecho>/gi, " ");
      for (const pass of PASSES) {
        if (!pass.match.test(text)) continue;
        const data = (await this.object(this.models.classify, pass.instructions, `<trecho>\n${text}\n</trecho>`, pass.schema)) as ChunkResult["data"];
        results.push({ chunk, pass: pass.name, data });
      }
    }
    return mergeChunkResults(results);
  }
}

export const DEFAULT_OPENAI_COMPAT_MODELS = {
  extract: "qwen3.5:9b",
  classify: "qwen3.5:9b",
  draft: "qwen3.5:9b",
  verify: "qwen3.5:9b",
  embed: "embeddinggemma",
} as const;

export interface OpenAiCompatibleGatewayOptions {
  baseUrl: string;
  apiKey?: string;
  models?: Partial<Record<"extract" | "classify" | "draft" | "verify" | "embed", string>>;
  fetch?: typeof fetch;
  /** Grammar-constrained JSON. Defaults to false: the local model stalls on long schemas, so `json_object` + compact key lists are used. */
  supportsStructuredOutputs?: boolean;
  /** Overrides the OCR model; omitted means OCR is unavailable on this provider. */
  ocrModel?: LanguageModel;
}

export function createOpenAiCompatibleAiGateway(options: OpenAiCompatibleGatewayOptions): OpenAiCompatibleAiGateway {
  const provider = createOpenAICompatible({
    name: "ollama",
    baseURL: options.baseUrl,
    apiKey: options.apiKey ?? "ollama",
    fetch: options.fetch,
    supportsStructuredOutputs: options.supportsStructuredOutputs ?? false,
  });
  const ids = { ...DEFAULT_OPENAI_COMPAT_MODELS, ...options.models };
  return new OpenAiCompatibleAiGateway({
    modelName: `${ids.extract} / ${ids.draft} / ${ids.embed}`,
    models: {
      extract: provider(ids.extract),
      classify: provider(ids.classify),
      draft: provider(ids.draft),
      verify: provider(ids.verify),
      ...(options.ocrModel && { ocr: options.ocrModel }),
      embed: provider.embeddingModel(ids.embed),
    },
  });
}
