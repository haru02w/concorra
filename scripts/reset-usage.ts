/**
 * Resets the monthly usage counters of an organization. Useful when a broken
 * run (bad provider config, network failure) burned the plan quota.
 *
 * Usage:
 *   pnpm usage:reset                          # lista os contadores do mês
 *   pnpm usage:reset --org 76819236000116     # zera a organização (id ou CNPJ)
 *   pnpm usage:reset --all --yes              # zera todas as organizações
 *   pnpm usage:reset --org <id> --metric analyses
 *   pnpm usage:reset --org <id> --all-periods # inclui meses anteriores
 *
 * Options:
 *   --org <id|cnpj>   organization id or CNPJ (digits only)
 *   --all             every organization (requires --yes)
 *   --metric <name>   analyses | bidPacks | members | rules
 *   --period <YYYY-MM>  restrict to one month (defaults to the current one)
 *   --all-periods     ignore the month filter
 *   --dry-run         only show what would be deleted
 *   --yes             confirm --all
 */
import "dotenv/config";
import { PLANS, type LimitedMetric } from "@/domain/billing/plans";
import { usagePeriod } from "@/domain/shared/dates";
import { loadEnv } from "@/infrastructure/config/env";
import { createPrisma } from "@/infrastructure/db/client";

const args = process.argv.slice(2);
const has = (name: string) => args.includes(name);
const value = (name: string) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
};

const orgArg = value("--org");
const metricArg = value("--metric");
const periodArg = value("--period");
const all = has("--all");
const allPeriods = has("--all-periods");
const dryRun = has("--dry-run");
const confirmed = has("--yes");

if (metricArg && !(metricArg in PLANS.free.limits)) {
  console.error(`Métrica inválida: ${metricArg}. Use uma de: ${Object.keys(PLANS.free.limits).join(", ")}.`);
  process.exit(1);
}

const db = createPrisma(loadEnv().DATABASE_URL);
const period = periodArg ?? usagePeriod(new Date());

if (!orgArg && !all) {
  const counters = await db.usageCounter.findMany({
    where: { ...(metricArg && { metric: metricArg }), ...(!allPeriods && { period }) },
    orderBy: [{ period: "desc" }, { metric: "asc" }],
    include: { organization: { select: { razaoSocial: true, cnpj: true, planId: true } } },
  });
  if (!counters.length) {
    console.log(`Nenhum contador de uso em ${period}.`);
  } else {
    console.log(`Contadores de uso${allPeriods ? "" : ` em ${period}`}:`);
    for (const c of counters) {
      const plan = PLANS[c.organization.planId as keyof typeof PLANS] ?? PLANS.free;
      const limit = plan.limits[c.metric as LimitedMetric];
      console.log(`  ${c.organization.cnpj} ${c.organization.razaoSocial} — ${c.metric}: ${c.count}${limit === null ? "" : `/${limit}`} (${c.period})`);
    }
    console.log("\nUse --org <id|cnpj> para zerar uma organização ou --all --yes para todas.");
  }
  await db.$disconnect();
  process.exit(0);
}

const orgs = await db.organization.findMany({
  where: orgArg
    ? { OR: [{ id: orgArg }, { cnpj: orgArg.replace(/\D/g, "") || orgArg }] }
    : {},
  select: { id: true, cnpj: true, razaoSocial: true, planId: true },
});

if (!orgs.length) {
  console.error(`Organização não encontrada: ${orgArg}`);
  process.exit(1);
}

const where = {
  organizationId: { in: orgs.map((org) => org.id) },
  ...(metricArg && { metric: metricArg }),
  ...(!allPeriods && { period }),
};
const counters = await db.usageCounter.findMany({ where, orderBy: [{ period: "desc" }, { metric: "asc" }] });

if (!counters.length) {
  console.log("Nenhum contador para zerar.");
  await db.$disconnect();
  process.exit(0);
}

console.log(`${dryRun ? "Removeria" : "Removendo"} ${counters.length} contador(es):`);
for (const c of counters) {
  const org = orgs.find((o) => o.id === c.organizationId);
  console.log(`  ${org?.cnpj} ${org?.razaoSocial} — ${c.metric}: ${c.count} (${c.period})`);
}

if (all && !confirmed && !dryRun) {
  console.error("\n--all apaga todas as organizações. Repita com --yes para confirmar.");
  await db.$disconnect();
  process.exit(1);
}

if (!dryRun) {
  const { count } = await db.usageCounter.deleteMany({ where });
  console.log(`\n${count} contador(es) zerado(s).`);
}

await db.$disconnect();
