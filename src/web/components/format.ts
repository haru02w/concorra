const TZ = "America/Sao_Paulo";

/** Null for missing or unparseable values, so formatting never throws "Invalid time value". */
function toValidDate(date: Date | string | null | undefined): Date | null {
  if (!date) return null;
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatDate(date: Date | string | null | undefined): string {
  const valid = toValidDate(date);
  return valid ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: TZ }).format(valid) : "—";
}

export function formatDateTime(date: Date | string | null | undefined): string {
  const valid = toValidDate(date);
  return valid ? new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: TZ }).format(valid) : "—";
}

export function formatMoney(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}

export function formatCents(cents: number | null | undefined): string {
  return cents === null || cents === undefined ? "—" : formatMoney(cents / 100);
}

export function daysUntil(date: Date | string | null | undefined, now = new Date()): number | null {
  if (!date) return null;
  return Math.ceil((new Date(date).getTime() - now.getTime()) / 86_400_000);
}
