import { z } from "zod";
import type { PageText } from "@/modules/shared/ports";
import type { Citation, NoticeExtraction } from "@/domain/analysis/extraction";
import type { DocumentKind } from "@/domain/documents/document";

/**
 * The remote qwen3.5:9b is a base model with a hybrid SSM architecture that
 * stops responding once the prompt passes ~250-300 chars. Full editais can be
 * hundreds of thousands of chars, so extraction is split into small chunks and
 * merged deterministically. Each prompt stays well under the model's limit.
 */
export const CHUNK_CHARS = 220;

export interface ExtractChunk {
  fileId: string;
  fileName: string;
  page: number;
  text: string;
}

/** Splits every page into small overlapping-free pieces; page/fileId are kept for citations. */
export function splitPages(pages: PageText[], maxChars = CHUNK_CHARS): ExtractChunk[] {
  const chunks: ExtractChunk[] = [];
  for (const page of pages) {
    const text = page.text.trim();
    if (!text) continue;
    for (let start = 0; start < text.length; start += maxChars) {
      chunks.push({ fileId: page.fileId, fileName: page.fileName, page: page.page, text: text.slice(start, start + maxChars) });
    }
  }
  return chunks;
}

/** Short schemas: the model stops responding with long JSON schemas in the prompt. */
/** The base model returns loosely typed values (null, booleans, numbers, scalars in arrays): coerce them. */
const textField = z.unknown().transform((value) =>
  value == null ? "" : typeof value === "string" ? value : JSON.stringify(value),
);
const listField = z.unknown().transform((value) => {
  const values = Array.isArray(value) ? value : value == null ? [] : [value];
  return values.map((item) => (typeof item === "string" ? item : JSON.stringify(item)));
});

/** Accent-, case- and separator-insensitive form of a key: "Impugnação" and "impugnacao" match. */
const canonicalKey = (key: string) =>
  key
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();

/**
 * The base model writes keys the Portuguese way ("impugnação", "sessão") or
 * drops some of them. Map keys back to the schema's spelling and fill missing
 * ones with null (coerced to "" / []), so one sloppy key does not fail the chunk.
 */
function looseObject<S extends z.ZodRawShape>(shape: S) {
  const keys = Object.keys(shape);
  const byCanonical = new Map(keys.map((key) => [canonicalKey(key), key]));
  return z.preprocess((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return value;
    const out: Record<string, unknown> = {};
    for (const [key, field] of Object.entries(value)) {
      const target = byCanonical.get(canonicalKey(key)) ?? key;
      if (!(target in out) || out[target] == null || out[target] === "") out[target] = field;
    }
    for (const key of keys) if (!(key in out)) out[key] = null;
    return out;
  }, z.object(shape));
}

export const DATOS_SCHEMA = looseObject({
  objeto: textField,
  abertura: textField,
  impugnacao: textField,
  esclarecimentos: textField,
  sessao: textField,
  portal: textField,
});
export const EXIGENCIAS_SCHEMA = looseObject({
  requirements: listField,
  declarations: listField,
  annexModels: listField,
  lots: listField,
});
export const CLAUSULAS_SCHEMA = looseObject({
  guarantee: textField,
  visitaTecnica: textField,
  samples: textField,
  penalties: textField,
  meEpp: textField,
  risks: listField,
});

export type PassName = "datos" | "exigencias" | "clausulas";
export type PassData = z.infer<typeof DATOS_SCHEMA> | z.infer<typeof EXIGENCIAS_SCHEMA> | z.infer<typeof CLAUSULAS_SCHEMA>;

export interface ExtractionPass {
  name: PassName;
  instructions: string;
  schema: z.ZodType;
  /** Only run the pass on chunks likely to contain its facts. */
  match: RegExp;
}

export const PASSES: ExtractionPass[] = [
  {
    name: "datos",
    instructions: 'Responda JSON: objeto, abertura, impugnacao, esclarecimentos, sessao, portal. Use "" se ausente.',
    schema: DATOS_SCHEMA,
    match: /objeto|abertura|impugna|esclarec|sess[ãa]o|portal|preg[ãa]o|edital|compras\.gov/i,
  },
  {
    name: "exigencias",
    instructions: "Responda JSON: requirements, declarations, annexModels, lots (listas de textos). Use [] se ausente.",
    schema: EXIGENCIAS_SCHEMA,
    match: /habilita|certid|atestado|balan[çc]o|declara|anexo|modelo|lote|fgts|cnd|contrato social|regularidade/i,
  },
  {
    name: "clausulas",
    instructions: 'Responda JSON: guarantee, visitaTecnica, samples, penalties, meEpp, risks (lista). Use "" e [] se ausente.',
    schema: CLAUSULAS_SCHEMA,
    match: /garantia|visita|amostra|penalidade|multa|risco|prazo|me\/?epp|exclusivo|suspens[ãa]o|entrega/i,
  },
];

/** The chunk itself is always a verbatim substring of its page, so it is a valid citation. */
export function chunkCitation(chunk: ExtractChunk, fact: string): Citation {
  const excerpt = fact.trim() && chunk.text.includes(fact.trim()) ? fact.trim() : chunk.text.trim();
  return { fileId: chunk.fileId, page: chunk.page, excerpt };
}

export interface ChunkResult {
  chunk: ExtractChunk;
  pass: PassName;
  data: PassData;
}

function asRecord(data: PassData): Record<string, unknown> {
  return data as unknown as Record<string, unknown>;
}

function firstString(results: ChunkResult[], key: string): string {
  for (const result of results) {
    const value = asRecord(result.data)[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function allStrings(results: ChunkResult[], key: string): { value: string; chunk: ExtractChunk }[] {
  const out: { value: string; chunk: ExtractChunk }[] = [];
  for (const result of results) {
    const values = asRecord(result.data)[key];
    if (!Array.isArray(values)) continue;
    for (const value of values) if (typeof value === "string" && value.trim()) out.push({ value: value.trim(), chunk: result.chunk });
  }
  return out;
}

/** Normalizes common Brazilian date formats to the ISO local date-time used by the domain. */
export function normalizeDate(value: string): string {
  const match = value.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\D+(\d{1,2})\s*[hH:])?(\d{2})?/);
  if (!match) return value;
  const [, day, month, year, hour, minute] = match;
  const hh = (hour ?? "00").padStart(2, "0");
  const mm = (minute ?? "00").padStart(2, "0");
  return `${year}-${month.padStart(2, "0")}-${day.padStart(2, "0")}T${hh}:${mm}:00`;
}

function guessCategory(description: string): NoticeExtraction["requirements"][number]["category"] {
  const text = description.toLowerCase();
  if (/certid|fgts|cnd|regularidade|fal[êe]ncia|balan[çc]o/.test(text)) return "fiscal_trabalhista";
  if (/atestado|capacidade t[ée]cnica|visita|amostra|qualifica[çc][ãa]o t[ée]cnica/.test(text)) return "tecnica";
  if (/balan[çc]o|garantia|capital|índice|patrim[ôo]nio/.test(text)) return "economico_financeira";
  if (/estatuto|contrato social|procura[çc][ãa]o|documenta[çc][ãa]o jur[íi]dica/.test(text)) return "juridica";
  return "outra";
}

function guessDocumentKind(description: string): DocumentKind | null {
  const text = description.toLowerCase();
  if (/fgts/.test(text)) return "crf_fgts";
  if (/federal|receita federal/.test(text)) return "cnd_federal";
  if (/estadual/.test(text)) return "cnd_estadual";
  if (/municipal/.test(text)) return "cnd_municipal";
  if (/fal[êe]ncia/.test(text)) return "falencia";
  if (/balan[çc]o/.test(text)) return "balanco";
  if (/contrato social|estatuto/.test(text)) return "contrato_social";
  if (/atestado/.test(text)) return "atestado";
  if (/alvar[áa]/.test(text)) return "alvara";
  return null;
}

function guessSeverity(detail: string): "low" | "medium" | "high" {
  const text = detail.toLowerCase();
  if (/alta|cr[íi]tico|grave|impede|exclusiv/.test(text)) return "high";
  if (/curto|restritiv|dif[íi]cil|multa|penal/.test(text)) return "medium";
  return "low";
}

function titleFor(value: string, max = 80): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** Merges every chunk result into one NoticeExtraction with page-accurate citations. */
export function mergeChunkResults(results: ChunkResult[]): NoticeExtraction {
  const datos = results.filter((r) => r.pass === "datos");
  const exigencias = results.filter((r) => r.pass === "exigencias");
  const clausulas = results.filter((r) => r.pass === "clausulas");

  const cited = (key: string, transform: (value: string) => string = (v) => v) => {
    const found = datos.find((r) => {
      const value = asRecord(r.data)[key];
      return typeof value === "string" && !!value.trim();
    });
    if (!found) return { value: transform(""), citation: null };
    const value = asRecord(found.data)[key] as string;
    return { value: transform(value), citation: chunkCitation(found.chunk, value) };
  };

  const requirements = allStrings(exigencias, "requirements").map(({ value, chunk }, i) => ({
    id: `r${i + 1}`,
    category: guessCategory(value),
    description: value,
    documentKind: guessDocumentKind(value),
    citation: chunkCitation(chunk, value),
  }));

  const declarations = allStrings(exigencias, "declarations").map(({ value, chunk }, i) => ({
    id: `d${i + 1}`,
    title: titleFor(value),
    description: value,
    citation: chunkCitation(chunk, value),
  }));

  const annexModels = allStrings(exigencias, "annexModels").map(({ value }) => ({
    title: titleFor(value),
    description: value,
  }));

  const lots = allStrings(exigencias, "lots").map(({ value }) => {
    const match = value.match(/^(?:lote|item)\s*(\d+)\s*[-–:.]?\s*(.*)$/i);
    return match ? { number: match[1], description: match[2] || value } : { number: "", description: value };
  });

  const risks = allStrings(clausulas, "risks").map(({ value, chunk }) => ({
    title: titleFor(value, 60),
    detail: value,
    severity: guessSeverity(value),
    citation: chunkCitation(chunk, value),
  }));

  const simpleCited = (key: string) => {
    const found = clausulas.find((r) => {
      const value = asRecord(r.data)[key];
      return typeof value === "string" && !!value.trim();
    });
    if (!found) return { value: null, citation: null };
    const value = asRecord(found.data)[key] as string;
    return { value, citation: chunkCitation(found.chunk, value) };
  };

  const meEpp = firstString(clausulas, "meEpp");
  const portal = firstString(datos, "portal");
  const objeto = cited("objeto");

  return {
    objeto: { value: objeto.value, citation: objeto.citation },
    lots,
    dates: {
      impugnacao: cited("impugnacao", normalizeDate),
      esclarecimentos: cited("esclarecimentos", normalizeDate),
      abertura: cited("abertura", normalizeDate),
      sessao: cited("sessao", normalizeDate),
    },
    requirements,
    declarations,
    annexModels,
    meEppExclusive: {
      value: /^(sim|true|exclusiv|1)$/i.test(meEpp) ? true : null,
      citation: meEpp ? chunkCitation(clausulas.find((r) => asRecord(r.data).meEpp === meEpp)!.chunk, meEpp) : null,
    },
    guarantee: simpleCited("guarantee"),
    visitaTecnica: simpleCited("visitaTecnica"),
    samples: simpleCited("samples"),
    penalties: simpleCited("penalties"),
    risks,
    submissionPortal: portal || null,
  };
}
