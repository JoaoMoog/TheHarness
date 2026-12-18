import type { AwsCostReading, DatadogMonitor, Dependency, DependencyReport, FinishedWork, ProductionIncident, RepositoryDef } from '../../domain/model';
import type { DependencyBump } from '../../domain/delivery/dependencies';
import { behindOf, sortDependencies } from '../../domain/delivery/dependencies';
import type { DependencyService, DependencyUpdateInput, DependencyUpdateResult, HealthService } from '../../application/ports';

/**
 * O exemplo das três frentes de produção: os alarmes que viraram (ou podem
 * virar) card, as bibliotecas de cada repositório e os cards fechados que a
 * estimativa compara. Tudo inventado, mas no formato do que a AWS, o npm, o
 * NuGet, a OSV e o Azure devolvem.
 */

const minutesAgo = (now: Date, minutes: number): string => new Date(now.getTime() - minutes * 60_000).toISOString();
const daysAgo = (now: Date, days: number, hour = 10): string => {
  const at = new Date(now);
  at.setDate(at.getDate() - days);
  at.setHours(hour, 0, 0, 0);
  return at.toISOString();
};

/** Dois alarmes: um esperando a pessoa (com a provável causa) e um que voltou ao normal sozinho e foi deixado de lado. */
export function sampleIncidents(now: Date): ProductionIncident[] {
  return [
    {
      id: 'inc-boletos-5xx',
      alarm: 'prod-portal-api-5xx',
      reason: 'Threshold Crossed: 1 out of the last 1 datapoints [27.0 (12/12/26 22:31:00)] was greater than the threshold (10.0).',
      since: minutesAgo(now, 18),
      detectedAt: minutesAgo(now, 17),
      logs: [
        {
          group: '/ecs/portal-api-prod',
          count: 27,
          samples: [
            'ERROR NullReferenceException at Boletos.SegundaVia.CalcularJuros(Boleto boleto) in src/Boletos/Juros.cs:line 58',
            'ERROR POST /api/boletos/segunda-via 500 em 112 ms',
            'ERROR NullReferenceException at Boletos.SegundaVia.CalcularJuros(Boleto boleto) in src/Boletos/Juros.cs:line 58',
          ],
        },
      ],
      cause: {
        releaseId: 'rel-vitrine',
        release: 'release/2026-12-11-2200',
        liveAt: minutesAgo(now, 60 * 20),
        suspect: { repository: 'portal-api', sha: '1001abcdef0123456789', subject: 'Ajusta o cálculo de juros da segunda via' },
        confidence: 'high',
      },
      systemId: 'portal',
      status: 'new',
    },
    {
      id: 'inc-dd-boletos-worker',
      alarm: '[prod] boletos-worker: visible message em DLQ retorno-bancario-dlq (processar-retorno)',
      source: 'datadog',
      link: 'https://app.datadoghq.com/monitors/90210',
      reason: 'max(last_10m):max:aws.sqs.approximate_number_of_messages_visible{queuename:*-dlq,env:prod} by {queuename,functionname} > 0',
      since: minutesAgo(now, 41),
      detectedAt: minutesAgo(now, 40),
      logs: [
        {
          group: 'service:boletos-worker',
          count: 63,
          samples: [
            'ERROR Falha ao ler o arquivo de retorno CNAB240: linha 418 com 239 posições (esperado 240)',
            'ERROR RetornoBancarioJob abortado: FormatException em Cnab240Parser.LerSegmentoT',
          ],
        },
      ],
      systemId: 'portal',
      status: 'new',
    },
    {
      id: 'inc-approver-latencia',
      alarm: 'prod-approver-api-latencia-p95',
      reason: 'Threshold Crossed: 3 out of the last 3 datapoints were greater than the threshold (1500.0).',
      since: minutesAgo(now, 60 * 5),
      detectedAt: minutesAgo(now, 60 * 5 - 1),
      logs: [{ group: '/ecs/approver-api-prod', count: 4, samples: ['WARN Timeout ao consultar alçadas (3000 ms) em Approver.Alcadas.Buscar'] }],
      systemId: 'approver',
      status: 'ignored',
      clearedAt: minutesAgo(now, 60 * 3),
    },
  ];
}

/** Os cards que a pessoa fechou no último ano, como o Azure de mentira devolve: para a estimativa comparar. */
export function sampleFinishedCards(now: Date): FinishedWork[] {
  const card = (id: number, title: string, type: string, startDays: number, endDays: number, project = 'Gestão de Demandas', completedWork?: number): FinishedWork => ({
    id: `c-${id}`,
    cardId: id,
    title,
    type,
    project,
    startedAt: daysAgo(now, startDays, 9),
    finishedAt: daysAgo(now, endDays, 17),
    ...(completedWork ? { completedWork } : {}),
    url: `https://dev.azure.com/empresa/Gest%C3%A3o%20de%20Demandas/_workitems/edit/${id}`,
  });
  return [
    card(4301, 'Erro ao gerar boleto com desconto', 'Bug', 40, 39, undefined, 6),
    card(4288, 'Segunda via de boleto com data errada', 'Bug', 52, 50),
    card(4250, 'Boleto vencido não calcula multa', 'Bug', 70, 68, undefined, 11),
    card(4199, 'Erro no arquivo de retorno do banco', 'Bug', 90, 87),
    card(4120, 'Juros do boleto arredondados errado', 'Bug', 120, 119, undefined, 5),
    card(4402, 'Extrato em CSV', 'User Story', 30, 24),
    card(4390, 'Relatório de pagamentos por período', 'User Story', 34, 27),
    card(4377, 'Filtro por status na lista de pagamentos', 'User Story', 45, 43),
    card(4366, 'Filtro por data na lista de pedidos', 'User Story', 60, 58, undefined, 9),
    card(4340, 'Aprovação de pedido por alçada', 'User Story', 80, 72),
    card(4333, 'Notificação de aprovação pendente', 'User Story', 85, 82),
    card(4310, 'Tela de login com dois fatores', 'User Story', 100, 93),
    card(4305, 'Ajuste no texto do e-mail de cobrança', 'Task', 102, 102, undefined, 2),
    card(4280, 'PIX: limite noturno configurável', 'User Story', 110, 105),
  ];
}

const dep = (name: string, ecosystem: Dependency['ecosystem'], manifest: string, current: string, latest: string, vulnerabilities: Dependency['vulnerabilities'] = [], dev = false): Dependency => ({
  name,
  ecosystem,
  manifest,
  current,
  latest,
  ...(behindOf(current, latest) ? { behind: behindOf(current, latest)! } : {}),
  vulnerabilities,
  ...(dev ? { dev: true } : {}),
});

/** O que o leitor de mentira acha em cada repositório do exemplo. */
function itemsOf(name: string): Dependency[] {
  if (name === 'portal-api') {
    return [
      dep('Newtonsoft.Json', 'nuget', 'src/Portal.Api/Portal.Api.csproj', '12.0.1', '13.0.4', [
        { id: 'GHSA-5crp-9r3c-p9vr', summary: 'Newtonsoft.Json trava com JSON muito aninhado (negação de serviço)', severity: 'high', fixedIn: '13.0.1', url: 'https://osv.dev/vulnerability/GHSA-5crp-9r3c-p9vr' },
      ]),
      dep('System.Text.Encodings.Web', 'nuget', 'src/Portal.Api/Portal.Api.csproj', '4.7.1', '9.0.0', [
        { id: 'GHSA-ghhp-997w-qr28', summary: 'Execução de código remoto ao codificar texto', severity: 'critical', fixedIn: '4.7.2', url: 'https://osv.dev/vulnerability/GHSA-ghhp-997w-qr28' },
      ]),
      dep('Dapper', 'nuget', 'src/Portal.Api/Portal.Api.csproj', '2.1.24', '2.1.66'),
      dep('Serilog.AspNetCore', 'nuget', 'src/Portal.Api/Portal.Api.csproj', '8.0.1', '9.0.0'),
      dep('xunit', 'nuget', 'tests/Portal.Api.Tests/Portal.Api.Tests.csproj', '2.9.2', '2.9.3', [], true),
      dep('FluentValidation', 'nuget', 'src/Portal.Api/Portal.Api.csproj', '11.11.0', '11.11.0'),
      dep('AutoMapper', 'nuget', 'src/Portal.Api/Portal.Api.csproj', '13.0.1', '14.0.0'),
      dep('Polly', 'nuget', 'src/Portal.Api/Portal.Api.csproj', '8.5.0', '8.6.4'),
    ];
  }
  if (name === 'portal-web') {
    return [
      dep('axios', 'npm', 'package.json', '1.6.0', '1.12.2', [
        { id: 'GHSA-jr5f-v2jv-69x6', summary: 'axios pode mandar o pedido para outro servidor com uma URL absoluta (SSRF)', severity: 'high', fixedIn: '1.8.2', url: 'https://osv.dev/vulnerability/GHSA-jr5f-v2jv-69x6' },
      ]),
      dep('react', 'npm', 'package.json', '18.3.1', '19.2.1'),
      dep('react-router-dom', 'npm', 'package.json', '6.26.2', '6.30.1'),
      dep('date-fns', 'npm', 'package.json', '3.6.0', '4.1.0'),
      dep('vite', 'npm', 'package.json', '5.4.8', '5.4.21', [
        { id: 'GHSA-vg6x-rcgg-rjx6', summary: 'O servidor de desenvolvimento deixa ler arquivos fora da pasta', severity: 'medium', fixedIn: '5.4.12', url: 'https://osv.dev/vulnerability/GHSA-vg6x-rcgg-rjx6' },
      ], true),
      dep('vitest', 'npm', 'package.json', '2.1.2', '2.1.9', [], true),
      dep('zod', 'npm', 'package.json', '3.23.8', '3.25.76'),
      dep('clsx', 'npm', 'package.json', '2.1.1', '2.1.1'),
    ];
  }
  if (name === 'portal-conciliacao') {
    return [
      dep('requests', 'pypi', 'requirements.txt', '2.31.0', '2.32.5', [
        { id: 'GHSA-9wx4-h78v-vm56', summary: 'requests mantém a verificação de certificado desligada depois do primeiro pedido', severity: 'medium', fixedIn: '2.32.0', url: 'https://osv.dev/vulnerability/GHSA-9wx4-h78v-vm56' },
      ]),
      dep('pandas', 'pypi', 'requirements.txt', '2.2.2', '2.3.3'),
      dep('boto3', 'pypi', 'requirements.txt', '1.35.10', '1.40.70'),
    ];
  }
  if (name === 'approver-api') {
    return [dep('Dapper', 'nuget', 'src/Approver.Api/Approver.Api.csproj', '2.1.66', '2.1.66'), dep('Polly', 'nuget', 'src/Approver.Api/Approver.Api.csproj', '8.6.4', '8.6.4')];
  }
  return [dep('react', 'npm', 'package.json', '19.2.1', '19.2.1'), dep('vite', 'npm', 'package.json', '7.1.12', '7.1.12', [], true)];
}

const MANIFESTS: Record<string, string[]> = {
  'portal-api': ['src/Portal.Api/Portal.Api.csproj', 'tests/Portal.Api.Tests/Portal.Api.Tests.csproj'],
  'portal-web': ['package.json'],
  'portal-conciliacao': ['requirements.txt'],
  'approver-api': ['src/Approver.Api/Approver.Api.csproj'],
  'approver-web': ['package.json'],
};

const nameOf = (path: string): string => path.replaceAll('\\', '/').split('/').pop() ?? path;

/** Os relatórios com que o exemplo abre: todos conferidos hoje cedo. */
export function sampleDependencies(now: Date, repositories: readonly RepositoryDef[]): DependencyReport[] {
  return repositories
    .filter((repository) => repository.localPath && MANIFESTS[repository.name])
    .map((repository) => ({
      repositoryId: repository.id,
      repository: repository.name,
      status: 'done' as const,
      checkedAt: minutesAgo(now, 95),
      items: sortDependencies(itemsOf(repository.name)),
      manifests: MANIFESTS[repository.name]!,
    }));
}

const wait = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(timer);
      reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    });
  });

/** O leitor de mentira: o que `itemsOf` diz, depois de um instante. */
export function pretendDependencies(delay: number): DependencyService {
  return {
    async check({ path, signal }) {
      await wait(delay, signal);
      const name = nameOf(path);
      return { items: itemsOf(name), manifests: MANIFESTS[name] ?? [] };
    },
  };
}

/**
 * O agente de mentira: testa uma por uma e deixa de fora as que mudam a
 * versão principal de uma biblioteca de tela (react, date-fns), como costuma
 * acontecer de verdade.
 */
export async function pretendUpdate(input: DependencyUpdateInput, delay: number): Promise<DependencyUpdateResult> {
  const testCommand = input.testCommand ?? (/api$/.test(input.path) ? 'dotnet test' : /conciliacao$/.test(input.path) ? 'pytest' : 'npm test');
  input.progress('Rodando os testes antes de mudar…');
  await wait(delay, input.signal);
  const applied: DependencyBump[] = [];
  const leftOut: Array<DependencyBump & { why: string }> = [];
  for (const bump of input.bumps) {
    input.progress(`Testando ${bump.name} ${bump.to}…`);
    await wait(delay * 0.6, input.signal);
    const major = Number(bump.to.split('.')[0]) > Number(bump.from.split('.')[0]);
    if (major && ['react', 'date-fns', 'AutoMapper'].includes(bump.name)) {
      leftOut.push({ ...bump, why: `${testCommand}: 3 testes falharam (FormatoData.test.ts: format is not a function)` });
    } else {
      applied.push(bump);
    }
  }
  return { applied, leftOut, testCommand, pushed: applied.length > 0 };
}

/**
 * Os monitores do Datadog de mentira: o mesmo formato do que a API devolve,
 * já nas palavras do app. Um em alerta (o da fila de retorno, que vira erro em
 * produção), um em aviso e os outros em ordem.
 */
export function sampleDatadogMonitors(now: Date): DatadogMonitor[] {
  return [
    {
      id: 90210,
      // O nome com as variáveis do Datadog, como a pessoa escreveu o monitor; o grupo diz a fila e a função.
      name: '[prod] boletos-worker: visible message em DLQ {{queuename.name}} ({{functionname.name}})',
      state: 'alert',
      services: ['boletos-worker'],
      triggeredAt: minutesAgo(now, 41),
      query: 'max(last_10m):max:aws.sqs.approximate_number_of_messages_visible{queuename:*-dlq,env:prod} by {queuename,functionname} > 0',
      groups: [
        { name: 'queuename:retorno-bancario-dlq,functionname:processar-retorno', state: 'alert', triggeredAt: minutesAgo(now, 41) },
        { name: 'queuename:remessa-dlq,functionname:gerar-remessa', state: 'ok' },
      ],
    },
    { id: 90211, name: '[prod] portal-api: latência p95 acima de 800 ms', state: 'warn', services: ['portal-api'], triggeredAt: minutesAgo(now, 12), query: 'avg(last_5m):p95:trace.http.request{service:portal-api,env:prod} > 0.8' },
    { id: 90212, name: '[prod] portal-api: taxa de erro 5xx', state: 'ok', services: ['portal-api'], query: 'sum(last_5m):trace.http.request.errors{service:portal-api,env:prod}.as_count() > 20' },
    { id: 90213, name: '[prod] approver-api: taxa de erro', state: 'ok', services: ['approver-api'] },
    { id: 90214, name: '[prod] approver-api: sem tráfego', state: 'ok', services: ['approver-api'] },
    { id: 90215, name: '[prod] notificacoes: e-mails na fila', state: 'nodata', services: ['notificacoes'] },
    { id: 90216, name: '[prod] gateway: CPU dos pods', state: 'ok', services: ['gateway'] },
    { id: 90217, name: '[prod] pagamentos-pix: webhooks recusados', state: 'ok', services: ['pagamentos-pix'] },
    { id: 90218, name: '[prod] login: falhas de login', state: 'ok', services: ['login'] },
  ];
}

/** Os erros nos logs da última hora e da anterior, por serviço, como a contagem do Datadog de mentira devolve. */
export const SAMPLE_DATADOG_ERRORS: Readonly<Record<string, number>> = { 'boletos-worker': 63, 'portal-api': 41, 'approver-api': 3, gateway: 0, 'pagamentos-pix': 7, login: 1, 'relatorios-batch': 12 };
export const SAMPLE_DATADOG_ERRORS_BEFORE: Readonly<Record<string, number>> = { 'boletos-worker': 2, 'portal-api': 38, 'approver-api': 5, 'pagamentos-pix': 9, login: 0, 'relatorios-batch': 11 };

/**
 * O custo da AWS do exemplo, como o Cost Explorer agrupa pela tag "sistema":
 * três semanas por dia, com o Portal subindo nos últimos dias (para a Sala
 * mostrar o aumento) e um pouco de recurso sem a tag.
 */
export function sampleAwsCost(now: Date): AwsCostReading {
  const days: AwsCostReading['days'] = [];
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (let back = 21; back >= 1; back -= 1) {
    const day = new Date(today - back * 86_400_000).toISOString().slice(0, 10);
    const wave = Math.sin(back * 1.7) * 0.6;
    const portal = back <= 4 ? 58.4 + wave * 2 : 41.2 + wave * 2;
    days.push({
      day,
      costs: { portal: round(portal), approver: round(18.6 + wave), 'dados-compartilhados': round(9.3 + wave / 2), '': round(3.1 + wave / 3) },
      ...(back <= 2 ? { estimated: true } : {}),
    });
  }
  return { at: minutesAgo(now, 95), tagKey: 'sistema', unit: 'USD', days };
}

const round = (value: number): number => Math.round(value * 100) / 100;

/** A AWS de mentira do exemplo: só o Cost Explorer, que responde com o mesmo custo do exemplo. */
export function pretendAwsCost(now: () => Date, delay: number): HealthService {
  return {
    available: () => true,
    async alarms() {
      return [];
    },
    async logErrors() {
      return { count: 0, samples: [], more: false };
    },
    async costs({ tagKey }) {
      await new Promise((resolve) => setTimeout(resolve, delay));
      const reading = sampleAwsCost(now());
      return {
        unit: reading.unit,
        results: reading.days.map((day) => ({ day: day.day, ...(day.estimated ? { estimated: true } : {}), groups: Object.entries(day.costs).map(([value, amount]) => ({ key: `${tagKey}$${value}`, amount })) })),
      };
    },
  };
}
