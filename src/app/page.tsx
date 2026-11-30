import Link from "next/link";
import { BellRingIcon, Building2Icon, CalendarClockIcon, CreditCardIcon, FileCheckIcon, FileTextIcon, QuoteIcon, RadarIcon, ShieldCheckIcon } from "lucide-react";
import { formatBrl, PLANS } from "@/domain/billing/plans";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { workosConfigured } from "@/infrastructure/config/env";
import { getContainer } from "@/web/server/container";
import { getSession } from "@/web/server/session";

const REPO_URL = "https://github.com/haru02w/concorra";
const SPEC_URL = "https://github.com/haru02w/concorra/blob/HEAD/docs/SPEC.md";

const ERRORS: Record<string, string> = {
  "auth-not-configured": "Login indisponível: WorkOS não está configurado neste ambiente.",
  "demo-not-seeded": "A conta de demonstração ainda não foi criada (rode `pnpm db:seed`).",
};

const STEPS = [
  { title: "Monitorar", text: "O sistema lê o PNCP continuamente e compara cada edital com o perfil e as regras da empresa." },
  { title: "Analisar", text: "Para os editais selecionados, a IA extrai exigências, prazos e riscos, e o código confere cada citação contra o texto original." },
  { title: "Decidir", text: "A empresa escolhe participar ou ignorar, com a opção de registrar o motivo." },
  { title: "Preparar", text: "O Concorra monta o checklist de habilitação, os documentos e a proposta, e aponta o que ainda falta." },
  { title: "Revisar e enviar", text: "Cada documento exige aprovação explícita. O envio é feito pela empresa, seguindo as instruções geradas." },
];

const FEATURES = [
  { icon: Building2Icon, title: "Perfil da empresa", text: "CNPJ, CNAEs, regiões, faixa de valores e porte. Atestados lidos por IA e indexados." },
  { icon: RadarIcon, title: "Radar de editais", text: "Ingestão agendada do PNCP para todo o Brasil, incluindo retificações." },
  { icon: BellRingIcon, title: "Regras e alertas", text: "Palavras-chave, UF, município, modalidade, valor e similaridade. Avisos por e-mail e no app." },
  { icon: QuoteIcon, title: "Análise com evidências", text: "Riscos, nota de aderência, documentos faltantes e recomendação ligados a trechos do edital." },
  { icon: FileCheckIcon, title: "Cofre de documentos", text: "Certidões com tipo, CNPJ e validade extraídos e conferidos, com alertas de vencimento." },
  { icon: FileTextIcon, title: "Pacote de participação", text: "Declarações, proposta, referências de preço e instruções de envio em DOCX e PDF." },
  { icon: CalendarClockIcon, title: "Calendário", text: "Prazos sincronizados com Google Agenda e Outlook, atualizados em retificações." },
  { icon: CreditCardIcon, title: "Planos e limites", text: "Free, Pro e Business com assinatura via AbacatePay e limites por organização." },
];

const TRUST = [
  { title: "Nada é enviado automaticamente", text: "O usuário revisa, aprova e submete a proposta. A decisão final é sempre da empresa." },
  { title: "A IA não fala sem evidência", text: "Um validador determinístico confere cada trecho citado. Se falhar, o dado é extraído de novo e, persistindo a falha, marcado como não verificado." },
  { title: "Preços nunca são preenchidos sozinhos", text: "Os valores de referência vêm de contratos anteriores. O preço da proposta é definido pelo usuário." },
  { title: "Orientação, não parecer jurídico", text: "As análises e os documentos são apoio à decisão e devem ser revisados pelo responsável da empresa." },
];

const limit = (n: number | null) => (n === null ? "Ilimitado" : String(n));

export default async function LandingPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const session = await getSession().catch(() => null);
  const { env } = getContainer();

  // Only advertise entries that actually work in this environment.
  const demoAvailable = env.DEMO_MODE;
  const accountAvailable = workosConfigured(env);

  const headerEntry = session ? (
    <Button nativeButton={false} render={<Link href="/radar" />}>Ir para o app</Button>
  ) : accountAvailable ? (
    <Button variant="outline" nativeButton={false} render={<a href="/sign-in" />}>Entrar com conta</Button>
  ) : demoAvailable ? (
    <Button variant="outline" nativeButton={false} render={<a href="/demo" />}>Entrar na demo</Button>
  ) : null;

  const heroEntries = (
    <>
      {session ? (
        <Button size="lg" nativeButton={false} render={<Link href="/radar" />}>Ir para o app</Button>
      ) : accountAvailable ? (
        <Button size="lg" variant={demoAvailable ? "outline" : "default"} nativeButton={false} render={<a href="/sign-in" />}>
          Entrar com conta
        </Button>
      ) : null}
      {demoAvailable && (
        <Button size="lg" variant={session || accountAvailable ? "outline" : "default"} nativeButton={false} render={<a href="/demo" />}>
          Entrar na demo
        </Button>
      )}
      {!session && !demoAvailable && !accountAvailable && (
        <Alert variant="destructive">
          <AlertDescription>Login indisponível: configure o WorkOS ou habilite DEMO_MODE.</AlertDescription>
        </Alert>
      )}
    </>
  );

  return (
    <div className="flex min-h-screen flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between p-4">
        <span className="text-lg font-semibold tracking-tight">Concorra</span>
        {headerEntry}
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 space-y-20 px-4 py-12">
        {error && ERRORS[error] && (
          <Alert variant="destructive">
            <AlertDescription>{ERRORS[error]}</AlertDescription>
          </Alert>
        )}

        <section className="grid items-center gap-10 lg:grid-cols-2">
          <div className="space-y-6 text-center lg:text-left">
            <h1 className="text-4xl font-bold tracking-tight md:text-6xl">Licitações certas, documentos prontos.</h1>
            <p className="mx-auto max-w-2xl text-lg text-muted-foreground lg:mx-0">
              O Concorra acompanha as contratações públicas no PNCP, mostra à empresa quais editais merecem atenção e prepara
              a documentação necessária para concorrer.
            </p>
            <div className="flex flex-wrap justify-center gap-3 lg:justify-start">{heroEntries}</div>
            <div className="flex flex-wrap justify-center gap-x-5 gap-y-2 text-sm lg:justify-start">
              <a href={REPO_URL} target="_blank" rel="noreferrer" className="underline underline-offset-4">Ver o repositório</a>
              <a href={SPEC_URL} target="_blank" rel="noreferrer" className="underline underline-offset-4">Ler a especificação</a>
            </div>
            {(demoAvailable || accountAvailable) && (
              <p className="text-sm text-muted-foreground">
                {demoAvailable && accountAvailable
                  ? "Demo com dados fictícios · Conta com dados reais."
                  : demoAvailable
                    ? "Demonstração com dados fictícios."
                    : "Acesso com sua conta e dados reais."}
              </p>
            )}
          </div>

          <aside className="rounded-xl border bg-card p-5 text-left shadow-sm" aria-label="Exemplo ilustrativo de citação verificada">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium">Análise de edital</span>
              <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">Citação verificada</span>
            </div>
            <dl className="mt-4 space-y-1 text-sm">
              <div>
                <dt className="text-muted-foreground">Exigência identificada</dt>
                <dd className="font-medium">Certidão negativa de débitos trabalhistas</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Origem no edital</dt>
                <dd className="font-medium">edital.pdf, página 14</dd>
              </div>
            </dl>
            <blockquote className="mt-3 border-l-2 border-emerald-600 pl-3 text-sm italic">
              “A licitante deverá apresentar certidão negativa de débitos trabalhistas, válida na data da sessão.”
            </blockquote>
            <p className="mt-3 text-xs text-muted-foreground">
              Exemplo fictício. Cada fato extraído pela IA traz arquivo, página e trecho literal, conferidos por código.
            </p>
          </aside>
        </section>

        <section className="space-y-4">
          <h2 className="text-2xl font-semibold">Para quem é</h2>
          <p className="max-w-3xl text-muted-foreground">
            Para empresas que vendem ao setor público, especialmente micro, pequenas e médias, que não têm uma equipe dedicada
            a licitações. Achar o edital certo e montar a habilitação consome tempo e traz risco de erro: um prazo perdido ou
            uma certidão vencida pode desclassificar a proposta. O Concorra reúne esse trabalho em um só fluxo, do aviso à
            entrega dos documentos, e mantém cada etapa verificável.
          </p>
        </section>

        <section className="space-y-6">
          <h2 className="text-2xl font-semibold">Como funciona</h2>
          <ol className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
            {STEPS.map((step, i) => (
              <li key={step.title} className="rounded-lg border p-4">
                <div className="text-sm text-muted-foreground">{i + 1}</div>
                <div className="font-medium">{step.title}</div>
                <p className="mt-1 text-sm text-muted-foreground">{step.text}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="space-y-6">
          <h2 className="text-2xl font-semibold">O que o Concorra faz</h2>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <Card key={title}>
                <CardHeader>
                  <Icon className="size-5" />
                  <CardTitle>{title}</CardTitle>
                  <CardDescription>{text}</CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        </section>

        <section className="space-y-6">
          <div className="flex items-center gap-2">
            <ShieldCheckIcon className="size-6" />
            <h2 className="text-2xl font-semibold">Como o Concorra mantém a confiança</h2>
          </div>
          <ul className="grid gap-4 md:grid-cols-2">
            {TRUST.map((item) => (
              <li key={item.title} className="rounded-lg border p-4">
                <h3 className="font-medium">{item.title}</h3>
                <p className="mt-1 text-sm text-muted-foreground">{item.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-6">
          <h2 className="text-2xl font-semibold">Planos</h2>
          <div className="grid gap-4 md:grid-cols-3">
            {Object.values(PLANS).map((plan) => (
              <Card key={plan.id}>
                <CardHeader>
                  <CardTitle>{plan.name}</CardTitle>
                  <CardDescription className="text-2xl font-semibold text-foreground">
                    {formatBrl(plan.priceCents)}
                    <span className="text-sm font-normal text-muted-foreground">/mês</span>
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <ul className="space-y-1 text-sm">
                    <li>Membros: {limit(plan.limits.members)}</li>
                    <li>Regras ativas: {limit(plan.limits.rules)}</li>
                    <li>Análises de IA/mês: {limit(plan.limits.analyses)}</li>
                    <li>Pacotes de licitação/mês: {limit(plan.limits.bidPacks)}</li>
                  </ul>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-2xl font-semibold">Tecnologia</h2>
          <p className="max-w-3xl text-muted-foreground">
            Aplicação Next.js e worker Node.js com filas pg-boss a partir de uma única base de código. Dados em PostgreSQL com
            pgvector, arquivos em armazenamento compatível com S3 e IA em um provedor configurável. Documentos gerados com
            pandoc e LaTeX, regra de negócio em um núcleo puro e cobertura por testes de ponta a ponta.
          </p>
          <p className="text-sm text-muted-foreground">
            Código aberto sob licença MIT e especificação completa no{" "}
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="underline">
              repositório
            </a>
            .
          </p>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 p-4 text-sm text-muted-foreground md:flex-row md:justify-between">
          <span>Concorra não envia propostas — você revisa e envia. Análises são orientativas.</span>
          <span>Hack Brasil 2026 · Logística &amp; Automação</span>
        </div>
      </footer>
    </div>
  );
}
