import { describe, expect, it } from "vitest";
import { parsePncpDateTime } from "./dates";

describe("parsePncpDateTime", () => {
  it("parses PNCP local date-times as Brasília time", () => {
    expect(parsePncpDateTime("2026-12-10T09:00:00")?.toISOString()).toBe("2026-12-10T12:00:00.000Z");
    expect(parsePncpDateTime("2026-12-10")?.toISOString()).toBe("2026-12-10T03:00:00.000Z");
  });

  it("keeps explicit offsets", () => {
    expect(parsePncpDateTime("2026-12-10T09:00:00Z")?.toISOString()).toBe("2026-12-10T09:00:00.000Z");
    expect(parsePncpDateTime("2026-12-10T09:00:00-03:00")?.toISOString()).toBe("2026-12-10T12:00:00.000Z");
  });

  it("returns null for free text instead of an invalid Date", () => {
    expect(parsePncpDateTime("10 de dezembro de 2026")).toBeNull();
    expect(parsePncpDateTime("a definir")).toBeNull();
    expect(parsePncpDateTime("")).toBeNull();
  });
});
