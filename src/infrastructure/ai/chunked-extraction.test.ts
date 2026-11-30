import { describe, expect, it } from "vitest";
import { CLAUSULAS_SCHEMA, chunkCitation, DATOS_SCHEMA, mergeChunkResults, normalizeDate, splitPages, type ChunkResult } from "./chunked-extraction";

const page = { fileId: "f1", fileName: "edital.pdf", page: 2, text: "Objeto: cadeiras. Abertura: 10/12/2026. Habilitação: CND e FGTS." };

describe("splitPages", () => {
  it("splits a page into bounded chunks that keep file and page", () => {
    const text = "x".repeat(500);
    const chunks = splitPages([{ ...page, text }], 220);
    expect(chunks).toHaveLength(3);
    expect(chunks.map((c) => c.text.length)).toEqual([220, 220, 60]);
    expect(chunks.every((c) => c.fileId === "f1" && c.page === 2)).toBe(true);
  });

  it("skips empty pages", () => {
    expect(splitPages([{ ...page, text: "   " }])).toEqual([]);
  });
});

describe("pass schemas", () => {
  it("accept accented keys from the model (qwen writes \"impugnação\", \"sessão\")", () => {
    const parsed = DATOS_SCHEMA.parse({ objeto: "limpeza", abertura: "", "impugnação": "01/12/2026", esclarecimentos: "", "sessão": "", portal: "" });
    expect(parsed).toEqual({ objeto: "limpeza", abertura: "", impugnacao: "01/12/2026", esclarecimentos: "", sessao: "", portal: "" });
  });

  it("match keys ignoring case and separators, and fill missing ones", () => {
    const parsed = CLAUSULAS_SCHEMA.parse({ Visita_Tecnica: "obrigatória", risks: "prazo curto" });
    expect(parsed).toEqual({ guarantee: "", visitaTecnica: "obrigatória", samples: "", penalties: "", meEpp: "", risks: ["prazo curto"] });
  });
});

describe("normalizeDate", () => {
  it("converts Brazilian dates to ISO local date-time", () => {
    expect(normalizeDate("10/12/2026 às 09h")).toBe("2026-12-10T09:00:00");
    expect(normalizeDate("03/12/2026")).toBe("2026-12-03T00:00:00");
  });

  it("leaves unknown formats untouched", () => {
    expect(normalizeDate("em breve")).toBe("em breve");
  });
});

describe("chunkCitation", () => {
  it("uses the fact when it is a verbatim substring of the chunk", () => {
    expect(chunkCitation({ ...page, text: page.text }, "cadeiras")).toEqual({ fileId: "f1", page: 2, excerpt: "cadeiras" });
  });

  it("falls back to the whole chunk so the excerpt always verifies", () => {
    const chunk = { ...page, text: "Habilitação: CND e FGTS." };
    expect(chunkCitation(chunk, "não encontrado").excerpt).toBe(chunk.text);
  });
});

describe("mergeChunkResults", () => {
  const chunk = { ...page, text: page.text };
  const results: ChunkResult[] = [
    { chunk, pass: "datos", data: { objeto: "cadeiras", abertura: "10/12/2026 às 09h", impugnacao: "", esclarecimentos: "", sessao: "", portal: "Compras.gov.br" } },
    { chunk, pass: "exigencias", data: { requirements: ["CND federal"], declarations: ["Declaração de idoneidade"], annexModels: [], lots: ["Lote 1 - cadeiras"] } },
    { chunk, pass: "clausulas", data: { guarantee: "5%", visitaTecnica: "", samples: "", penalties: "", meEpp: "não", risks: ["prazo curto"] } },
  ];

  it("merges every field with a page-accurate citation", () => {
    const extraction = mergeChunkResults(results);
    expect(extraction.objeto).toEqual({ value: "cadeiras", citation: { fileId: "f1", page: 2, excerpt: "cadeiras" } });
    expect(extraction.dates.abertura.value).toBe("2026-12-10T09:00:00");
    expect(extraction.dates.abertura.citation?.page).toBe(2);
    expect(extraction.requirements[0]).toMatchObject({ id: "r1", description: "CND federal" });
    expect(extraction.requirements[0].documentKind).toBe("cnd_federal");
    expect(extraction.declarations[0].id).toBe("d1");
    expect(extraction.lots[0]).toEqual({ number: "1", description: "cadeiras" });
    expect(extraction.guarantee.value).toBe("5%");
    expect(extraction.meEppExclusive.value).toBeNull();
    expect(extraction.risks[0]).toMatchObject({ severity: "medium", detail: "prazo curto" });
    expect(extraction.submissionPortal).toBe("Compras.gov.br");
  });

  it("returns empty values when no chunk matched", () => {
    const extraction = mergeChunkResults([]);
    expect(extraction.objeto.citation).toBeNull();
    expect(extraction.requirements).toEqual([]);
    expect(extraction.dates.abertura.value).toBe("");
  });
});
