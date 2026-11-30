import { embedMany, generateText, JSONParseError, NoObjectGeneratedError, NoOutputGeneratedError, Output, TypeValidationError, type EmbeddingModel, type LanguageModel } from "ai";
import type { z } from "zod";
import type { AiGateway, DocumentExtraction, DraftRequest, ExperienceExtraction, PageText } from "@/modules/shared/ports";
import { OcrUnavailableError } from "@/modules/shared/gateways";
import type { NoticeExtraction } from "@/domain/analysis/extraction";
import type { VerificationIssue } from "@/domain/bid/bid";
import { EMBEDDING_DIMENSIONS } from "@/domain/shared/vector";
import { CHAT_TIMEOUT_MS, EMBED_MAX_BYTES_PER_REQUEST, EMBED_MAX_INPUT_BYTES, EMBED_MAX_INPUTS_PER_REQUEST, EMBED_TIMEOUT_MS, planEmbedBatches, truncateUtf8 } from "./embed-batcher";
import * as P from "./prompts";
import * as S from "./schemas";

/** Provider-agnostic set of models: one per task plus the embedding model. */
export interface AiModels {
  extract: LanguageModel;
  classify: LanguageModel;
  draft: LanguageModel;
  verify: LanguageModel;
  /** Absent when OCR is disabled. */
  ocr?: LanguageModel;
  embed: EmbeddingModel;
}

type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
type ProviderOptions = Record<string, Record<string, JsonValue>>;

export interface AiGatewayOptions {
  models: AiModels;
  /** Shown in logs/metrics, e.g. "gemini-2.5-pro / gemini-embedding-001". */
  modelName: string;
  chatTimeoutMs?: number;
  embedTimeoutMs?: number;
}

function isSchemaFailure(error: unknown): boolean {
  return NoObjectGeneratedError.isInstance(error) || NoOutputGeneratedError.isInstance(error) || TypeValidationError.isInstance(error) || JSONParseError.isInstance(error);
}

/**
 * Task logic (prompts, schemas, retries, batching) shared by every provider.
 * Subclasses only wire models and provider-specific call options.
 */
export abstract class BaseAiGateway implements AiGateway {
  readonly modelName: string;
  protected readonly models: AiModels;
  private readonly chatTimeoutMs: number;
  private readonly embedTimeoutMs: number;

  constructor(options: AiGatewayOptions) {
    this.models = options.models;
    this.modelName = options.modelName;
    this.chatTimeoutMs = options.chatTimeoutMs ?? CHAT_TIMEOUT_MS;
    this.embedTimeoutMs = options.embedTimeoutMs ?? EMBED_TIMEOUT_MS;
  }

  /** Provider-specific options merged into every chat call. */
  protected chatOptions(): ProviderOptions | undefined {
    return undefined;
  }

  /** Provider-specific options for embedding calls (e.g. Gemini task types). */
  protected embedOptions(_purpose: "document" | "query"): ProviderOptions | undefined {
    return undefined;
  }

  /** Total prompt budget (instructions + prompt). Local models can stall on long inputs. */
  protected maxPromptChars(): number {
    return Number.POSITIVE_INFINITY;
  }

  /** Instruction budget; defaults to unlimited. */
  protected maxInstructionsChars(): number {
    return Number.POSITIVE_INFINITY;
  }

  private boundedPrompt(instructions: string, prompt: string): string {
    const budget = this.maxPromptChars() - instructions.length;
    return budget <= 0 ? prompt.slice(0, 60) : prompt.slice(0, budget);
  }

  /** Structured output with one retry when the model returns invalid JSON / schema. */
  protected async object<T extends z.ZodType>(model: LanguageModel, instructions: string, prompt: string, schema: T): Promise<z.infer<T>> {
    for (let attempt = 0; ; attempt++) {
      try {
        const boundedInstructions = instructions.slice(0, this.maxInstructionsChars());
        const { output } = await generateText({
          model,
          instructions: boundedInstructions,
          prompt: this.boundedPrompt(boundedInstructions, prompt),
          output: Output.object({ schema }),
          providerOptions: this.chatOptions(),
          temperature: 0,
          // Focused schemas need a few hundred tokens, not thousands: an 8k
          // budget on a base model burns the GPU and causes schema drift.
          maxOutputTokens: 1024,
          maxRetries: 0,
          abortSignal: AbortSignal.timeout(this.chatTimeoutMs),
        });
        return output as z.infer<T>;
      } catch (error) {
        if (attempt >= 1 || !isSchemaFailure(error)) throw error;
      }
    }
  }

  private async callEmbed(values: string[], purpose: "document" | "query"): Promise<number[][]> {
    const { embeddings } = await embedMany({
      model: this.models.embed,
      values,
      maxParallelCalls: 1,
      maxRetries: 0,
      providerOptions: this.embedOptions(purpose),
      abortSignal: AbortSignal.timeout(this.embedTimeoutMs),
    });
    for (const embedding of embeddings) {
      if (embedding.length !== EMBEDDING_DIMENSIONS) {
        throw new Error(`Embedding model returned ${embedding.length} dimensions, expected ${EMBEDDING_DIMENSIONS}. Use a 768-dim model (e.g. embeddinggemma) or migrate the vector columns.`);
      }
    }
    return embeddings;
  }

  async embed(texts: string[], purpose: "document" | "query"): Promise<number[][]> {
    if (!texts.length) return [];
    const values = texts.map((text) => truncateUtf8(text, EMBED_MAX_INPUT_BYTES));
    const out: number[][] = [];
    const groups = planEmbedBatches(values, { maxBytes: EMBED_MAX_BYTES_PER_REQUEST, maxInputs: EMBED_MAX_INPUTS_PER_REQUEST });
    for (const [i, group] of groups.entries()) {
      // Give the small remote embedding model room between requests: bursts make it stall.
      if (i) await new Promise((resolve) => setTimeout(resolve, 150));
      out.push(...(await this.embedGroup(group, purpose)));
    }
    return out;
  }

  /** Batched first; on timeout/failure, retries input by input. */
  private async embedGroup(group: string[], purpose: "document" | "query"): Promise<number[][]> {
    try {
      return await this.callEmbed(group, purpose);
    } catch {
      const out: number[][] = [];
      for (const value of group) out.push((await this.callEmbed([value], purpose))[0]);
      return out;
    }
  }

  async extractNotice(input: { pages: PageText[]; retryPaths?: string[]; previous?: NoticeExtraction }): Promise<NoticeExtraction> {
    const retry = input.retryPaths?.length ? { paths: input.retryPaths, previous: input.previous } : undefined;
    return this.object(this.models.extract, P.EXTRACT_INSTRUCTIONS, P.extractPrompt(input.pages, retry), S.noticeExtractionSchema);
  }

  async classifyCnae(input: { objeto: string; cnaes: string[]; expertise: string }): Promise<{ compatible: boolean; reason: string }> {
    return this.object(this.models.classify, P.CLASSIFY_INSTRUCTIONS, P.classifyPrompt(input), S.cnaeSchema);
  }

  async extractDocument(input: { text: string; fileName: string }): Promise<DocumentExtraction> {
    return this.object(this.models.classify, P.DOCUMENT_INSTRUCTIONS, P.wrapDocument(input.text, input.fileName), S.documentExtractionSchema);
  }

  async extractExperience(input: { text: string; fileName: string }): Promise<ExperienceExtraction> {
    return this.object(this.models.classify, P.EXPERIENCE_INSTRUCTIONS, P.wrapDocument(input.text, input.fileName), S.experienceExtractionSchema);
  }

  async ocr(input: { bytes: Uint8Array; mediaType: string }): Promise<string[]> {
    if (!this.models.ocr) throw new OcrUnavailableError();
    const { text } = await generateText({
      model: this.models.ocr,
      instructions: P.OCR_INSTRUCTIONS,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "Transcreva o documento anexo." },
            { type: "file", data: input.bytes, mediaType: input.mediaType },
          ],
        },
      ],
      providerOptions: this.chatOptions(),
      temperature: 0,
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(this.chatTimeoutMs),
    });
    return text
      .split(new RegExp(`^\\s*${P.PAGE_MARKER.replace(/[<>]/g, "\\$&")}\\s*$`, "m"))
      .map((page) => page.trim())
      .filter(Boolean);
  }

  async draft(input: DraftRequest): Promise<Record<string, string>> {
    if (!input.slots.length) return {};
    return (await this.object(this.models.draft, P.DRAFT_INSTRUCTIONS, P.draftPrompt(input), S.draftSchema(input.slots))) as Record<string, string>;
  }

  async verifyDocument(input: { markdown: string; requirements: string[] }): Promise<VerificationIssue[]> {
    const { issues } = await this.object(this.models.verify, P.VERIFY_INSTRUCTIONS, P.verifyPrompt(input), S.verificationSchema);
    return issues;
  }

  async submissionInstructions(input: Parameters<AiGateway["submissionInstructions"]>[0]): Promise<string> {
    const boundedInstructions = P.INSTRUCTIONS_INSTRUCTIONS.slice(0, this.maxInstructionsChars());
    const { text } = await generateText({
      model: this.models.draft,
      instructions: boundedInstructions,
      prompt: this.boundedPrompt(boundedInstructions, P.instructionsPrompt(input)),
      providerOptions: this.chatOptions(),
      temperature: 0,
      maxOutputTokens: 4096,
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(this.chatTimeoutMs),
    });
    return text.trim();
  }
}
