import { createGoogle } from "@ai-sdk/google";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import type { LanguageModel } from "ai";
import type { AiGateway } from "@/modules/shared/ports";
import type { Env } from "../config/env";
import type { AiModels } from "./gateway-base";
import { createGeminiAiGateway, DEFAULT_GEMINI_MODELS } from "./gemini-gateway";
import { createOpenAiCompatibleAiGateway, DEFAULT_OPENAI_COMPAT_MODELS } from "./openai-compatible-gateway";
import { SplitAiGateway } from "./split-gateway";
import { installAiWarningFilter } from "./warnings";

installAiWarningFilter();

type Provider = "gemini" | "openai-compatible";

function geminiModelIds(env: Env): Partial<Record<keyof AiModels, string>> {
  return {
    ...(env.GEMINI_MODEL_EXTRACT && { extract: env.GEMINI_MODEL_EXTRACT }),
    ...(env.GEMINI_MODEL_CLASSIFY && { classify: env.GEMINI_MODEL_CLASSIFY }),
    ...(env.GEMINI_MODEL_DRAFT && { draft: env.GEMINI_MODEL_DRAFT }),
    ...(env.GEMINI_MODEL_VERIFY && { verify: env.GEMINI_MODEL_VERIFY }),
    ...(env.GEMINI_MODEL_OCR && { ocr: env.GEMINI_MODEL_OCR }),
    ...(env.GEMINI_MODEL_EMBED && { embed: env.GEMINI_MODEL_EMBED }),
  };
}

function openAiModelIds(env: Env): Partial<Record<"extract" | "classify" | "draft" | "verify" | "embed", string>> {
  const chat = env.OPENAI_COMPAT_MODEL_CHAT;
  return {
    ...(chat && { extract: chat, classify: chat, draft: chat, verify: chat }),
    ...(env.OPENAI_COMPAT_MODEL_EMBED && { embed: env.OPENAI_COMPAT_MODEL_EMBED }),
  };
}

/**
 * The OCR model, resolved independently from the chat provider:
 * `undefined` = let the chat provider pick its default, `null` = OCR disabled.
 */
function resolveOcrModel(env: Env): LanguageModel | null | undefined {
  if (env.OCR_PROVIDER === "off") return null;
  if (env.OCR_PROVIDER === env.CHAT_PROVIDER) return undefined;
  if (env.OCR_PROVIDER === "gemini") {
    if (!env.GEMINI_API_KEY) return null;
    return createGoogle({ apiKey: env.GEMINI_API_KEY })(env.GEMINI_MODEL_OCR ?? DEFAULT_GEMINI_MODELS.ocr);
  }
  if (!env.OPENAI_COMPAT_BASE_URL) return null;
  const provider = createOpenAICompatible({
    name: "ollama-ocr",
    baseURL: env.OPENAI_COMPAT_BASE_URL,
    apiKey: env.OPENAI_COMPAT_API_KEY ?? "ollama",
  });
  return provider(env.OPENAI_COMPAT_MODEL_OCR ?? DEFAULT_OPENAI_COMPAT_MODELS.extract);
}

function buildGateway(env: Env, provider: Provider, ocrModel: LanguageModel | null | undefined): AiGateway | null {
  if (provider === "openai-compatible") {
    if (!env.OPENAI_COMPAT_BASE_URL) return null;
    return createOpenAiCompatibleAiGateway({
      baseUrl: env.OPENAI_COMPAT_BASE_URL,
      apiKey: env.OPENAI_COMPAT_API_KEY,
      models: openAiModelIds(env),
      ...(ocrModel && { ocrModel }),
    });
  }
  if (!env.GEMINI_API_KEY) return null;
  return createGeminiAiGateway({ apiKey: env.GEMINI_API_KEY, models: geminiModelIds(env), ocrModel });
}

/**
 * Builds the AI gateway from env. Returns null when the selected provider has no
 * credentials, so the container can expose a loud "not configured" error.
 *
 * `MOCK_EXTERNAL` keeps the real Gemini adapter with a fake network, so the mock
 * covers every task (including OCR) regardless of the provider settings.
 */
export function createAiGateway(env: Env, mockFetch?: typeof fetch): AiGateway | null {
  if (env.MOCK_EXTERNAL) {
    return createGeminiAiGateway({ apiKey: "mock-gemini-key", models: geminiModelIds(env), fetch: mockFetch });
  }
  const ocrModel = resolveOcrModel(env);
  const chat = buildGateway(env, env.CHAT_PROVIDER, ocrModel);
  if (!chat) return null;
  if (env.EMBED_PROVIDER === env.CHAT_PROVIDER) return chat;
  const embedder = buildGateway(env, env.EMBED_PROVIDER, ocrModel);
  return embedder ? new SplitAiGateway(chat, embedder) : chat;
}
