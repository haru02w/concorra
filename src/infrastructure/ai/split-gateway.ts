import type { AiGateway, DocumentExtraction, DraftRequest, ExperienceExtraction, PageText } from "@/modules/shared/ports";
import type { NoticeExtraction } from "@/domain/analysis/extraction";
import type { VerificationIssue } from "@/domain/bid/bid";

/** Uses one gateway for chat tasks and another for embeddings (e.g. Gemini chat + local embeddings). */
export class SplitAiGateway implements AiGateway {
  readonly modelName: string;

  constructor(
    private readonly chat: AiGateway,
    private readonly embedder: AiGateway,
  ) {
    this.modelName = `${chat.modelName} + ${embedder.modelName}`;
  }

  embed(texts: string[], purpose: "document" | "query"): Promise<number[][]> {
    return this.embedder.embed(texts, purpose);
  }

  extractNotice(input: { pages: PageText[]; retryPaths?: string[]; previous?: NoticeExtraction }): Promise<NoticeExtraction> {
    return this.chat.extractNotice(input);
  }

  classifyCnae(input: { objeto: string; cnaes: string[]; expertise: string }): Promise<{ compatible: boolean; reason: string }> {
    return this.chat.classifyCnae(input);
  }

  extractDocument(input: { text: string; fileName: string }): Promise<DocumentExtraction> {
    return this.chat.extractDocument(input);
  }

  extractExperience(input: { text: string; fileName: string }): Promise<ExperienceExtraction> {
    return this.chat.extractExperience(input);
  }

  ocr(input: { bytes: Uint8Array; mediaType: string }): Promise<string[]> {
    return this.chat.ocr(input);
  }

  draft(input: DraftRequest): Promise<Record<string, string>> {
    return this.chat.draft(input);
  }

  verifyDocument(input: { markdown: string; requirements: string[] }): Promise<VerificationIssue[]> {
    return this.chat.verifyDocument(input);
  }

  submissionInstructions(input: Parameters<AiGateway["submissionInstructions"]>[0]): Promise<string> {
    return this.chat.submissionInstructions(input);
  }
}
