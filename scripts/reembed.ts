/**
 * Recomputes every pgvector embedding with the configured EMBED_PROVIDER.
 *
 * Required after switching embedding models: vectors from different models live
 * in different spaces, so old rows would silently rank wrong.
 *
 * Usage: pnpm ai:reembed [--dry-run]
 */
import "dotenv/config";
import { createAiGateway } from "@/infrastructure/ai/factory";
import { loadEnv } from "@/infrastructure/config/env";
import { createPrisma } from "@/infrastructure/db/client";
import { noticeSearchText } from "@/domain/notice/notice";
import { profileText } from "@/domain/organization/organization";
import { l2normalize, toPgVector } from "@/domain/shared/vector";

const PAGE = 200;
const dryRun = process.argv.includes("--dry-run");

const env = loadEnv();
const db = createPrisma(env.DATABASE_URL);
// MOCK_EXTERNAL would fake the embeddings; a real re-index must use the real provider.
const configured = createAiGateway({ ...env, MOCK_EXTERNAL: false });
if (!configured) {
  console.error("Nenhum provedor de IA configurado (GEMINI_API_KEY ou OPENAI_COMPAT_BASE_URL).");
  process.exit(1);
}
const ai = configured;

let updated = 0;

async function save(sql: string, params: (string | number)[], embedding: number[]): Promise<void> {
  updated++;
  if (dryRun) return;
  await db.$executeRawUnsafe(sql, toPgVector(l2normalize(embedding)), ...params);
}

async function embedPage<T>(rows: T[], text: (row: T) => string, purpose: "document" | "query"): Promise<number[][]> {
  return ai.embed(rows.map(text), purpose);
}

function progress(name: string, count: number): void {
  if (count % (PAGE * 5) === 0) console.log(`[${name}] ${count} linhas`);
}

async function reembedOrganizations(): Promise<void> {
  let cursor: string | undefined;
  let seen = 0;
  for (;;) {
    const rows = await db.organization.findMany({
      take: PAGE,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      orderBy: { id: "asc" },
      select: { id: true, razaoSocial: true, expertiseText: true, cnaePrincipal: true, cnaesSecundarios: true },
    });
    if (!rows.length) break;
    cursor = rows[rows.length - 1].id;
    const experiences = await db.experience.findMany({
      where: { organizationId: { in: rows.map((row) => row.id) } },
      select: { organizationId: true, object: true, quantities: true },
    });
    const byOrg = new Map<string, { object: string; quantities: string | null }[]>();
    for (const experience of experiences) {
      const list = byOrg.get(experience.organizationId) ?? [];
      list.push(experience);
      byOrg.set(experience.organizationId, list);
    }
    const texts = rows.map((row) => profileText(row, byOrg.get(row.id) ?? []));
    const embeddings = await embedPage(texts, (text) => text, "query");
    for (const [i, row] of rows.entries()) {
      if (!texts[i].trim()) continue;
      await save(`UPDATE "Organization" SET "profileEmbedding" = $1::vector WHERE id = $2`, [row.id], embeddings[i]);
    }
    seen += rows.length;
    progress("Organization", seen);
  }
}

async function reembedExperiences(): Promise<void> {
  let cursor: string | undefined;
  let seen = 0;
  for (;;) {
    const rows = await db.experience.findMany({
      take: PAGE,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      orderBy: { id: "asc" },
      select: { id: true, object: true },
    });
    if (!rows.length) break;
    cursor = rows[rows.length - 1].id;
    const embeddings = await embedPage(rows, (row) => row.object, "document");
    for (const [i, row] of rows.entries()) {
      await save(`UPDATE "Experience" SET embedding = $1::vector WHERE id = $2`, [row.id], embeddings[i]);
    }
    seen += rows.length;
    progress("Experience", seen);
  }
}

async function reembedNotices(): Promise<void> {
  let cursor: string | undefined;
  let seen = 0;
  for (;;) {
    const rows = await db.notice.findMany({
      take: PAGE,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      orderBy: { id: "asc" },
      select: { id: true, objeto: true, informacaoComplementar: true },
    });
    if (!rows.length) break;
    cursor = rows[rows.length - 1].id;
    const items = await db.noticeItem.findMany({
      where: { noticeId: { in: rows.map((row) => row.id) } },
      select: { noticeId: true, descricao: true },
    });
    const byNotice = new Map<string, { descricao: string }[]>();
    for (const item of items) {
      const list = byNotice.get(item.noticeId) ?? [];
      list.push(item);
      byNotice.set(item.noticeId, list);
    }
    const texts = rows.map((row) => noticeSearchText(row, byNotice.get(row.id) ?? []));
    const embeddings = await embedPage(texts, (text) => text, "document");
    for (const [i, row] of rows.entries()) {
      await save(`UPDATE "Notice" SET embedding = $1::vector WHERE id = $2`, [row.id], embeddings[i]);
    }
    seen += rows.length;
    progress("Notice", seen);
  }
}

async function reembedNoticeItems(): Promise<void> {
  let cursor: { noticeId: string; numeroItem: number } | undefined;
  let seen = 0;
  for (;;) {
    const rows = await db.noticeItem.findMany({
      take: PAGE,
      ...(cursor && { cursor: { noticeId_numeroItem: cursor }, skip: 1 }),
      orderBy: [{ noticeId: "asc" }, { numeroItem: "asc" }],
      select: { noticeId: true, numeroItem: true, descricao: true },
    });
    if (!rows.length) break;
    const last = rows[rows.length - 1];
    cursor = { noticeId: last.noticeId, numeroItem: last.numeroItem };
    const embeddings = await embedPage(rows, (row) => row.descricao, "document");
    for (const [i, row] of rows.entries()) {
      await save(`UPDATE "NoticeItem" SET embedding = $1::vector WHERE "noticeId" = $2 AND "numeroItem" = $3`, [row.noticeId, row.numeroItem], embeddings[i]);
    }
    seen += rows.length;
    progress("NoticeItem", seen);
  }
}

async function reembedNoticeChunks(): Promise<void> {
  let cursor: string | undefined;
  let seen = 0;
  for (;;) {
    const rows = await db.noticeChunk.findMany({
      take: PAGE,
      ...(cursor && { cursor: { id: cursor }, skip: 1 }),
      orderBy: { id: "asc" },
      select: { id: true, text: true },
    });
    if (!rows.length) break;
    cursor = rows[rows.length - 1].id;
    const embeddings = await embedPage(rows, (row) => row.text, "document");
    for (const [i, row] of rows.entries()) {
      await save(`UPDATE "NoticeChunk" SET embedding = $1::vector WHERE id = $2`, [row.id], embeddings[i]);
    }
    seen += rows.length;
    progress("NoticeChunk", seen);
  }
}

async function reembedContractItems(): Promise<void> {
  let cursor: { numeroControlePNCP: string; numeroItem: number } | undefined;
  let seen = 0;
  for (;;) {
    const rows = await db.contractItem.findMany({
      take: PAGE,
      ...(cursor && { cursor: { numeroControlePNCP_numeroItem: cursor }, skip: 1 }),
      orderBy: [{ numeroControlePNCP: "asc" }, { numeroItem: "asc" }],
      select: { numeroControlePNCP: true, numeroItem: true, descricao: true },
    });
    if (!rows.length) break;
    const last = rows[rows.length - 1];
    cursor = { numeroControlePNCP: last.numeroControlePNCP, numeroItem: last.numeroItem };
    const embeddings = await embedPage(rows, (row) => row.descricao, "document");
    for (const [i, row] of rows.entries()) {
      await save(`UPDATE "ContractItem" SET embedding = $1::vector WHERE "numeroControlePNCP" = $2 AND "numeroItem" = $3`, [row.numeroControlePNCP, row.numeroItem], embeddings[i]);
    }
    seen += rows.length;
    progress("ContractItem", seen);
  }
}

console.log(`Re-embedding com ${ai.modelName}${dryRun ? " (dry-run)" : ""}`);
await reembedOrganizations();
await reembedExperiences();
await reembedNotices();
await reembedNoticeItems();
await reembedNoticeChunks();
await reembedContractItems();
console.log(`${dryRun ? "Simularia" : "Atualizou"} ${updated} embeddings.`);
await db.$disconnect();
