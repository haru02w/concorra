import type { CompanyData, CompanyLookup } from "@/modules/shared/ports";
import { parsePorte } from "@/domain/organization/organization";
import { onlyDigits } from "@/domain/shared/cnpj";
import { CompanyLookupError } from "@/domain/shared/errors";

const BASE = "https://brasilapi.com.br/api/cnpj/v1";
const TTL_MS = 24 * 60 * 60 * 1000;
/** BrasilAPI sits behind Cloudflare; the default Node fetch User-Agent is rejected with 403. */
const USER_AGENT = "Concorra/0.1 (+https://github.com/haru02w/concorra)";
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const RETRY_DELAYS_MS = [300, 900];

function isTimeout(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return name === "TimeoutError" || name === "AbortError";
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

const clean = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : null);

export function mapBrasilApiCompany(cnpj: string, b: Json): CompanyData {
  const endereco = [
    [clean(b.descricao_tipo_de_logradouro), clean(b.logradouro)].filter(Boolean).join(" "),
    clean(b.numero),
    clean(b.complemento),
    clean(b.bairro),
    [clean(b.municipio), clean(b.uf)].filter(Boolean).join("/"),
    clean(b.cep) ? `CEP ${clean(b.cep)}` : null,
  ]
    .filter((p) => p)
    .join(", ");
  const qsa: Json[] = Array.isArray(b.qsa) ? b.qsa : [];
  const admin = qsa.find((s) => /administrador/i.test(s.qualificacao_socio ?? "")) ?? qsa[0];
  return {
    cnpj,
    razaoSocial: clean(b.razao_social) ?? "",
    nomeFantasia: clean(b.nome_fantasia),
    porte: parsePorte(b.porte),
    cnaePrincipal: b.cnae_fiscal ? `${b.cnae_fiscal} - ${b.cnae_fiscal_descricao ?? ""}`.trim() : null,
    cnaesSecundarios: (Array.isArray(b.cnaes_secundarios) ? b.cnaes_secundarios : [])
      .filter((c: Json) => c.codigo && c.codigo !== 0)
      .map((c: Json) => `${c.codigo} - ${c.descricao ?? ""}`.trim()),
    endereco: endereco || null,
    municipio: clean(b.municipio),
    uf: clean(b.uf),
    representante: clean(admin?.nome_socio),
  };
}

export class BrasilApiCompanyLookup implements CompanyLookup {
  private readonly fetch: typeof fetch;
  private readonly now: () => number;
  private readonly cache = new Map<string, { at: number; value: CompanyData | null }>();

  constructor(options: { fetch?: typeof fetch; now?: () => number } = {}) {
    this.fetch = options.fetch ?? fetch;
    this.now = options.now ?? Date.now;
  }

  async findByCnpj(cnpj: string): Promise<CompanyData | null> {
    const digits = onlyDigits(cnpj);
    const cached = this.cache.get(digits);
    if (cached && this.now() - cached.at < TTL_MS) return cached.value;
    const res = await this.request(digits);
    if (res.status === 404) {
      this.cache.set(digits, { at: this.now(), value: null });
      return null;
    }
    if (!res.ok) throw this.toError(res.status);
    const value = mapBrasilApiCompany(digits, await res.json());
    this.cache.set(digits, { at: this.now(), value });
    return value;
  }

  /** GET with retries for transient failures (429/5xx). 403 is a config problem, never retried. */
  private async request(digits: string): Promise<Response> {
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await this.fetch(`${BASE}/${digits}`, {
          headers: { Accept: "application/json", "User-Agent": USER_AGENT },
          signal: AbortSignal.timeout(15_000),
        });
      } catch (error) {
        if (isTimeout(error)) throw new CompanyLookupError("timeout", "A consulta ao CNPJ demorou demais. Tente novamente.");
        throw new CompanyLookupError("unavailable", "Não foi possível falar com o serviço de consulta de CNPJ. Tente novamente.");
      }
      if (RETRYABLE_STATUS.has(res.status) && attempt < RETRY_DELAYS_MS.length) {
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS_MS[attempt]));
        continue;
      }
      return res;
    }
  }

  private toError(status: number): CompanyLookupError {
    if (status === 403) {
      console.error("[brasilapi] 403: requisição bloqueada (WAF/Cloudflare). Verifique o User-Agent enviado.");
      return new CompanyLookupError("blocked", "O serviço de consulta de CNPJ bloqueou a requisição. Preencha manualmente ou tente mais tarde.");
    }
    if (status === 429) return new CompanyLookupError("rate-limited", "Limite de consultas de CNPJ atingido. Tente novamente em alguns instantes.");
    return new CompanyLookupError("unavailable", `Serviço de consulta de CNPJ indisponível (HTTP ${status}). Preencha manualmente ou tente mais tarde.`);
  }
}
